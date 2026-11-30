Exécuté le 2026-11-29T16:18:53.746Z — 8 workers concurrents, chacun avec sa connexion.

### File d'attente : 2000 jobs, 8 workers

Attendu : chaque job traité exactement 1 fois.

| | PostgreSQL 17 | MySQL 8.4 (REPEATABLE READ) | MySQL 8.4 (READ COMMITTED) | MongoDB 8.0 |
|---|---|---|---|---|
| mécanisme défendu | 2000 × 1, **0 × ≥2**, 0 × 0 — 1485 ms, 0 conflits rejoués | 2000 × 1, **0 × ≥2**, 0 × 0 — 8905 ms, 4451 conflits rejoués | 2000 × 1, **0 × ≥2**, 0 × 0 — 2714 ms, 0 conflits rejoués | 2000 × 1, **0 × ≥2**, 0 × 0 — 1170 ms, 0 conflits rejoués |
| contrôle naïf | 2 × 1, **1998 × ≥2**, 0 × 0 — 9062 ms, 0 conflits rejoués | 5 × 1, **1995 × ≥2**, 0 × 0 — 20907 ms, 0 conflits rejoués | 1 × 1, **1999 × ≥2**, 0 × 0 — 15769 ms, 0 conflits rejoués | 4 × 1, **1996 × ≥2**, 0 × 0 — 6905 ms, 0 conflits rejoués |

### Déduplication : 500 occurrences vues par 8 polls qui se chevauchent

Attendu : 500 runs, un par occurrence.

| | PostgreSQL 17 | MySQL 8.4 (REPEATABLE READ) | MySQL 8.4 (READ COMMITTED) | MongoDB 8.0 |
|---|---|---|---|---|
| mécanisme défendu | 500 runs pour 500 occurrences (**0 en double**) — 939 ms, 0 conflits rejoués | 500 runs pour 500 occurrences (**0 en double**) — 1967 ms, 0 conflits rejoués | 500 runs pour 500 occurrences (**0 en double**) — 1971 ms, 0 conflits rejoués | 500 runs pour 500 occurrences (**0 en double**) — 1895 ms, 0 conflits rejoués |
| contrôle naïf | 506 runs pour 500 occurrences (**6 en double**) — 759 ms, 0 conflits rejoués | 515 runs pour 500 occurrences (**15 en double**) — 1371 ms, 0 conflits rejoués | 512 runs pour 500 occurrences (**12 en double**) — 1286 ms, 0 conflits rejoués | 503 runs pour 500 occurrences (**3 en double**) — 1880 ms, 0 conflits rejoués |

### Transaction sur deux tables / collections (curseur + événement + run)

| | PostgreSQL 17 | MySQL 8.4 (REPEATABLE READ) | MySQL 8.4 (READ COMMITTED) | MongoDB 8.0 |
|---|---|---|---|---|
| transaction | acceptée | acceptée | acceptée | **refusée** : This MongoDB deployment does not support retryable writes. Please add retryWrites=false to your connection string. |

### Injection sur un login (identifiants de test)

Attendu : connecté seulement avec le bon mot de passe.

| Requête | Corps envoyé | PostgreSQL 17 | MySQL 8.4 (REPEATABLE READ) | MySQL 8.4 (READ COMMITTED) | MongoDB 8.0 |
|---|---|---|---|---|---|
| concaténation de chaînes | bon mot de passe (contrôle) | **connecté en admin** | **connecté en admin** | **connecté en admin** | sans objet |
| concaténation de chaînes | mauvais mot de passe (contrôle) | refusé | refusé | refusé | sans objet |
| concaténation de chaînes | injection SQL `admin' -- ` | **connecté en admin** | **connecté en admin** | **connecté en admin** | sans objet |
| concaténation de chaînes | objet `{"password":1}` | refusé | refusé | refusé | sans objet |
| concaténation de chaînes | opérateur `{"$ne":null}` | refusé | refusé | refusé | sans objet |
| paramétrée / filtre du driver | bon mot de passe (contrôle) | **connecté en admin** | **connecté en admin** | **connecté en admin** | **connecté en admin** |
| paramétrée / filtre du driver | mauvais mot de passe (contrôle) | refusé | refusé | refusé | refusé |
| paramétrée / filtre du driver | injection SQL `admin' -- ` | refusé | refusé | refusé | refusé |
| paramétrée / filtre du driver | objet `{"password":1}` | refusé | refusé | refusé | refusé |
| paramétrée / filtre du driver | opérateur `{"$ne":null}` | refusé | refusé | refusé | **connecté en admin** |
