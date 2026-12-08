# ADR-0007 : Sessions opaques hachées en base plutôt que JWT

- **Date** : 02/12/2026
- **Statut** : Acceptée, implémentée (#115)
- **Décidé par** : Marin

## Pourquoi un ADR
Le premier découpage du travail prévoyait des JWT, alors que le schéma avait une table `sessions`. Ce choix décide
si une déconnexion est réelle, et il sert la feature SEC-AUTH.

## Contexte
Après la connexion, le client reçoit un jeton qu'il renvoie à chaque requête. AREA a un seul serveur et une base
consultée de toute façon à chaque requête.

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet |
|---|---|---|
| JWT signé | « Se déconnecter » n'efface que la copie du client : un jeton copié reste valide jusqu'à son expiration. Un compte piraté ne peut pas être coupé tout de suite. | Son avantage (vérifier sans base, entre plusieurs serveurs) ne sert pas ici. Ajouter une liste noire en base revient à une session, en plus compliqué. |
| **Jeton opaque, haché en base** | Le serveur supprime la ligne : le jeton meurt immédiatement | Choisie |

## Décision
- Jeton de 256 bits aléatoires (`randomBytes(32)`, base64url). La base ne stocke que son SHA-256 : un vol de la base ne donne aucune session.
- SHA-256 suffit (pas argon2) : le jeton est aléatoire, il n'existe pas de liste de valeurs probables à essayer.
- Durée : 7 jours, sans prolongation. `POST /auth/logout` supprime la ligne.

## Conséquences acceptées
- Une lecture en base par requête authentifiée (par clé primaire).
- L'utilisateur se reconnecte toutes les semaines, même s'il est actif.
- Les sessions expirées restent en base jusqu'à la purge du worker (#127) ; elles sont déjà refusées à la lecture.

## Preuves
`apps/server/test/auth-core.test.ts` (la base ne contient jamais le jeton, une session expirée est refusée) et
`auth.test.ts` (après logout, le jeton ne marche plus).
