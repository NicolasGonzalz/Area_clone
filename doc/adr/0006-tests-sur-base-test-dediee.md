# ADR-0006 : Tests sur un vrai PostgreSQL, dans une base `_test` dédiée

- **Date** : 02/12/2026
- **Statut** : Acceptée, implémentée
- **Décidé par** : Daniel

## Pourquoi un ADR
Les garanties d'AREA (dédup, prise de job unique) reposent sur le comportement réel de PostgreSQL. La façon de les
tester décide de ce qu'on peut vraiment prouver.

## Contexte
Les tests de la file prennent, terminent et purgent les jobs de **toute** la base. Lancés sur la base de dev, ils
modifiaient les données des développeurs, et le worker de `docker compose` leur volait leurs jobs.

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet |
|---|---|---|
| Base simulée en mémoire (pg-mem) ou mocks | Tests rapides, sans Docker | `SKIP LOCKED` et `ON CONFLICT` ne seraient pas prouvés : ce sont justement eux qu'on teste |
| Base de dev, chaque test dans une transaction annulée | Rien ne reste en base | Les tests de concurrence ont besoin de lignes validées, visibles par plusieurs connexions |
| Un conteneur Postgres neuf par lancement (Testcontainers) | Isolation totale | Plus lent, et Docker dans la CI en plus du service Postgres |
| **Base `<base de dev>_test`** | Créée et migrée avant la suite | Choisie |

## Décision
- `vitest.config.ts` remplace `DATABASE_URL` par `<base>_test` (ou `TEST_DATABASE_URL`).
- `test/global-setup.ts` crée la base si besoin et applique les migrations. Garde-fou : le nom doit finir par `_test`, sinon tout s'arrête.
- Les fichiers de test tournent l'un après l'autre (`fileParallelism: false`).

## Conséquences acceptées
- La suite est séquentielle (une dizaine de secondes).
- Il faut un Postgres qui tourne pour lancer les tests, en local comme en CI (service `postgres` du job `server`).
