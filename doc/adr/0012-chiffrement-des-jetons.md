# ADR-0012 : Chiffrement des jetons OAuth au repos (AES-256-GCM, clés versionnées)

- **Date** : 12/12/2026
- **Statut** : Acceptée, implémentée : module (#95), branché sur `service_connections` et `webhook_subscriptions` (#25, #157).
- **Décidé par** : Marin

## Pourquoi un ADR
Les jetons OAuth (Discord, GitHub…) donnent accès aux comptes des utilisateurs chez ces services. Une copie de la
base (dump, sauvegarde, accès en lecture) ne doit pas suffire à s'en servir. C'est la feature SEC-CRYPTO.

## Options étudiées

| Sujet | Option écartée | Pourquoi pas | Choix |
|---|---|---|---|
| Où chiffrer | Chiffrement du disque ou `pgcrypto` dans Postgres | Disque : un dump SQL reste en clair. `pgcrypto` : la clé passe dans les requêtes SQL, donc dans les logs de Postgres | **Dans l'application**, avant l'écriture |
| Algorithme | AES-CBC, ou AES-CTR + HMAC | CBC sans MAC : une valeur modifiée n'est pas détectée. CTR + HMAC : correct, mais deux clés et un ordre à ne pas rater | **AES-256-GCM** (`node:crypto`, aucune dépendance) : chiffre et détecte toute modification |
| Clé | Dans le code, dans la base, ou dérivée d'un mot de passe | Une fuite du repo ou de la base donnerait la clé avec les données | **32 octets aléatoires** dans `TOKEN_ENCRYPTION_KEY`, seulement dans `apps/server/.env` (non commité) |
| Rotation | Une seule clé, sans version | Changer la clé rendrait tous les jetons illisibles d'un coup | **Id de clé dans chaque valeur** : on lit avec n'importe quelle clé connue, on chiffre avec la courante |

## Décision (détails)
- Module `src/shared/token-cipher.ts`, utilisé par l'api (écriture au callback OAuth) et le worker (lecture avant un appel).
- Valeur stockée : `<id>.<iv>.<tag>.<texte chiffré>` en base64url. Exemple : `k1.Xq3…`.
- IV de 12 octets **tiré au hasard à chaque chiffrement** : avec GCM, réutiliser un IV sous la même clé casse tout.
- Tag de 16 octets, vérifié par `decipher.final()` : une erreur, jamais rattrapée.
- Encodage base64url exigé à l'identique : un caractère modifié est refusé même s'il donnerait les mêmes octets.
- Clé absente, de mauvaise taille ou en double : le processus s'arrête au démarrage. Les messages d'erreur citent
  l'id de la clé, jamais la clé.

## Rotation de clé
1. Générer la nouvelle clé : `openssl rand -base64 32`.
2. Dans `.env` : `TOKEN_ENCRYPTION_KEY=k2:<nouvelle>` et `TOKEN_ENCRYPTION_OLD_KEYS=k1:<ancienne>`. Redémarrer l'api
   et le worker : les nouveaux jetons sont chiffrés avec `k2`, les anciens restent lisibles.
3. Rechiffrer les anciennes valeurs (`isStale()` les repère). Pas encore de script : à faire à la main, ou demander aux
   utilisateurs de reconnecter leurs services.
4. Quand plus aucune valeur n'est en `k1` : retirer `TOKEN_ENCRYPTION_OLD_KEYS`.

Clé compromise : même procédure, en faisant l'étape 3 tout de suite. Clé perdue : les jetons sont perdus, les
utilisateurs reconnectent leurs services (accepté : aucune donnée de l'utilisateur n'est perdue chez nous).

## Conséquences acceptées
- La clé et les données sont sur la même machine : un attaquant qui contrôle le serveur lit les jetons. Le chiffrement
  protège contre la fuite de la base seule (dump, sauvegarde), pas contre la prise du serveur.
- Pas de lien entre une valeur chiffrée et sa ligne (pas d'AAD) : quelqu'un qui peut **écrire** en base pourrait
  déplacer un jeton chiffré d'une ligne à l'autre. Accepté : il pourrait déjà modifier les workflows directement.

## Preuves
`apps/server/test/token-cipher.test.ts` (22 tests : aller-retour, IV différent à chaque fois, un bit modifié dans
l'iv, le tag ou le texte refusé, rotation, clés invalides).
Contrôles négatifs faits : avec un IV fixe, le test « IV neuf » échoue ; sans l'encodage strict, les deux tests
« mal formé » échouent.
Chiffrement branché : `src/connections/oauth.ts` (écriture au callback), `src/engine/credentials.ts` (lecture par le
worker), `src/triggers/webhooks.ts` (secret des webhooks).
Reste pour #95 : le dump de `service_connections` après une vraie connexion, et aucun jeton dans les logs d'un run.
