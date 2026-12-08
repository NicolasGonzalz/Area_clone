# ADR-0009 : Web en cookie HttpOnly avec contrôle d'Origin, mobile en Bearer

- **Date** : 07/12/2026
- **Statut** : Acceptée, implémentée (#115, contrat 0.2.0)
- **Décidé par** : Marin, après relecture du groupe
- **Remplace** : [ADR-0008](0008-bearer-pour-tous-les-clients.md)

## Pourquoi un ADR
Ça fixe comment chaque client prouve son identité, et la protection contre le CSRF de tout le site.

## Contexte
Voir l'[ADR-0008](0008-bearer-pour-tous-les-clients.md). Un cookie est joint automatiquement par le navigateur, y
compris aux requêtes lancées par un autre site : il faut alors se protéger du CSRF. Le web appelle l'API par le
proxy nginx (`/api/`), donc depuis la même origine.

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet |
|---|---|---|
| Bearer partout (ADR-0008) | Le web garde le jeton en JavaScript | Une faille XSS vole la session |
| Cookie + jeton anti-CSRF (synchronizer ou double-submit) | Une route pour obtenir le jeton anti-CSRF, et un en-tête en plus sur chaque requête du web | Un deuxième secret à gérer, alors que l'en-tête `Origin` suffit pour des navigateurs modernes |
| Cookie `SameSite=Strict` seul | Arriver sur AREA depuis un lien (le mail de confirmation, par exemple) n'envoie pas le cookie : l'utilisateur semble déconnecté | Mauvaise expérience, et ne vérifie pas l'origine |
| **`SameSite=Lax` + contrôle de l'`Origin`** | Le navigateur envoie toujours `Origin` sur une requête qui modifie, et un site tiers ne peut pas le falsifier | Choisie |

## Décision
- **Web** : `POST /auth/login` répond 204 et pose `area_session` (`HttpOnly; Secure; SameSite=Lax; Path=/`). Le jeton n'est jamais dans le corps de la réponse.
- **Mobile** : `POST /auth/token` répond 200 `{ token, expires_at }`, à envoyer en `Authorization: Bearer`.
- **CSRF** : une requête POST, PUT, PATCH ou DELETE authentifiée par le cookie doit avoir `Origin` égal à `WEB_URL`, sinon 403 `invalid_origin`. Une requête Bearer n'est pas concernée : un site tiers ne peut pas ajouter cet en-tête.
- **Routes protégées par défaut** : elles sont enregistrées dans un contexte Fastify qui applique le contrôle à toutes ses routes (`app.ts`). On ne peut pas oublier la protection sur une nouvelle route.

## Conséquences acceptées
- `WEB_URL` doit être exactement l'origine du front : à changer pour chaque déploiement.
- Une requête qui modifie, envoyée avec le cookie mais sans `Origin` (curl, par exemple), est refusée.
- Le cookie `Secure` marche sur `http://localhost`, mais exige HTTPS sur toute autre adresse.
- Deux routes de login au lieu d'une.

## Preuves
`apps/server/test/auth.test.ts` : attributs du cookie, Bearer, 403 sans Origin ou avec une Origin étrangère, session
intacte après la tentative. Contrôle négatif fait : sans le contrôle d'Origin, ce test échoue.
