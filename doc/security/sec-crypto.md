# SEC-CRYPTO : chiffrement des jetons au repos

Preuve au format de [area-security_evidence.pdf](../../sujet/area-security_evidence.pdf). Décisions et alternatives :
[ADR-0012](../adr/0012-chiffrement-des-jetons.md). Tous les jetons montrés ici sont faux.

## Affirmation
Une copie de la base ne donne aucun jeton OAuth ni secret de webhook utilisable, et aucun n'apparaît dans les logs.

## Scénario d'attaque
- **Attaquant** : il a une copie de la base (sauvegarde qui a fuité, accès en lecture), mais pas le serveur ni son `.env`.
- **Cible** : `service_connections.access_token` et `refresh_token`, `webhook_subscriptions.secret`.
- **Action** : chercher les jetons dans le dump, puis appeler l'API du service avec.
- **Impact sans protection** : avec un jeton GitHub (scope `repo`), lire et modifier les dépôts privés de
  l'utilisateur. Avec le secret d'un webhook, envoyer de faux événements qu'AREA accepte.

## Reproduction

### A. Automatique, sans compte GitHub
PostgreSQL lancé et `apps/server/.env` créé (voir le [README](../../README.md)), dans `apps/server` :
```
npx vitest run test/sec-crypto.test.ts
```
Un AREA complet tourne sur un faux GitHub : connexion OAuth2, webhook signé, création d'une issue par le moteur. Les
jetons sont tirés au hasard, donc le test sait exactement quoi chercher dans toutes les tables et dans les logs.

### B. En direct, sur le produit
Après avoir connecté GitHub sur la page Services et exécuté un workflow qui crée une issue, à la racine du dépôt :
```
docker compose exec postgres pg_dump -U area --data-only --column-inserts -t service_connections -t webhook_subscriptions area
docker compose logs api worker | grep -cE 'gh[ors]_|k1\.'
```
Attendu : des valeurs `k1.…` dans le dump, et `0` ligne dans les logs.

Modifier un caractère du jeton en base :
```
docker compose exec postgres psql -U area -c "UPDATE service_connections SET access_token = overlay(access_token placing (CASE WHEN substr(access_token, 6, 1) = 'A' THEN 'B' ELSE 'A' END) from 6 for 1) WHERE service = 'github'"
```
Attendu : l'exécution suivante échoue avec `credentials_unreadable` dans l'historique. Pour réparer, reconnecter GitHub.
À faire avec GitHub : pour Discord, le worker utilise le jeton du bot, pas celui de l'utilisateur.

## Preuve observée (14/12/2026)
`pg_dump` de la base de test, valeurs tronquées :

| Colonne | Avant (sans chiffrement) | Après |
|---|---|---|
| `access_token` | `gho_faux_1ffec567-b834-…` | `k1.kpOXHirWy2BV1fnL.gymE7WOc….mfWYHPpX…` |
| `refresh_token` | `ghr_faux_32d8aef1-9ef0-…` | `k1.NN5WlFwI9fLvbKFl.9k0fiZQK….zL-FEQb3…` |
| `secret` (webhook) | `c4edd5502bfcf65f…` | `k1.R6EDd2pHvBlsJTVb.ivijLqTB…._RWSygwO…` |

Lecture d'une valeur : `<id de la clé>.<iv>.<tag>.<texte chiffré>`.

## Protection
- **AES-256-GCM**, qui chiffre et détecte toute modification : `apps/server/src/shared/token-cipher.ts`.
- **Écriture** : `src/connections/oauth.ts` (jetons), `src/triggers/webhooks.ts` (secrets des webhooks).
- **Lecture** : `src/engine/credentials.ts`, juste avant l'appel au service.
- **Clé** : `TOKEN_ENCRYPTION_KEY`, dans `apps/server/.env` (ignoré par git), jamais en base. Création : README.
- **Rotation** : chaque valeur porte l'id de sa clé. Procédure, et sort des anciennes valeurs : ADR-0012.
- **Logs** : les erreurs y sont écrites sous forme de codes (`src/worker/errors.ts`), sans jeton.

## Vérification

| Attaque rejouée | Résultat |
|---|---|
| Chercher les 3 secrets dans toutes les tables, sans chiffrement | 3 trouvés : la recherche fonctionne |
| La même recherche avec le chiffrement, après un run complet | 0 trouvé, et les 3 valeurs `k1.…` sont bien dans le dump |
| Modifier un octet du jeton en base | Job en échec `credentials_unreadable`, GitHub n'est pas appelé |
| Chercher les secrets, en clair et chiffrés, dans les logs (un run réussi, un run en échec) | 0 trouvé, alors que GitHub a bien reçu le jeton |

Le test a aussi été vérifié en sabotant le code. Il échoue dans les 5 cas : jeton stocké en clair, secret de webhook
stocké en clair, jeton écrit dans l'historique, jeton loggé par l'api, jeton chiffré loggé par le worker.

## Limites
- **Serveur compromis** : la clé y est aussi, donc les jetons sont lisibles.
- **Le reste du dump est lisible** : emails, workflows et contenu des exécutions. Les mots de passe et les jetons de
  session y sont seulement hachés.
- **Pas de lien entre une valeur et sa ligne** (pas d'AAD) : qui peut écrire en base peut déplacer un jeton chiffré.
- **Pas de script de rechiffrement** après une rotation de clé : à faire à la main.
- **Le `code` OAuth2 est dans les logs de l'api** (adresse du callback). Ce n'est pas un jeton : il sert une seule
  fois, et l'échanger demande le secret client et le `code_verifier` PKCE. À masquer pour le Final.
