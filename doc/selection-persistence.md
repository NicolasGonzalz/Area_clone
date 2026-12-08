# Document de sélection persistance

Ce document couvre la base de données et la couche d'accès depuis Node.js. La base sert aussi de **file
d'attente** : la table `runs` est à la fois la file du worker et l'historique (pas de Redis, pas de broker).

> **Mise à jour du 01/12/2026** : le modèle mesuré ici (`runs` = file et historique, workflow en un seul JSONB) a été
> remplacé avant le code : la file est la table `jobs`, l'historique `runs` + `run_steps`, et le workflow est en
> lignes `workflow_nodes`. Voir [ADR-0002](adr/0002-moteur-noeuds-et-file-jobs.md). Les mesures de ce document
> (prise de job, dédup, transactions) restent valables : ce sont les mêmes mécanismes.

## Besoin

Ce que le sujet et notre architecture demandent à la persistance :

- **une occurrence = exactement une exécution** (le sujet, section Hooks, interdit de traiter la même occurrence comme un nouvel événement) : une occurrence vue par plusieurs polls ne crée qu'un seul run ;
- **chaque run pris par un seul worker**, même avec plusieurs workers en parallèle ;
- **une transaction** qui couvre le curseur du hook, l'événement et le run : tout ou rien, même si le worker est tué ;
- **résister aux injections** venant des corps de requête ;
- stocker les workflows (JSON) et des données relationnelles (utilisateurs, identités, connexions, runs).

## Candidats

| Candidat | Version testée | Driver Node |
|---|---|---|
| PostgreSQL | 17 | pg 8.23 |
| MySQL (InnoDB) | 8.4 | mysql2 3.24 |
| MongoDB | 8.0, instance seule | mongodb 7.9 |

Couche d'accès, testée sur PostgreSQL : **Drizzle 0.45**, **Prisma 7.10**, et le driver `pg` seul comme référence.

**SQLite** est écarté sans être codé : il n'accepte qu'un seul écrivain à la fois, alors que l'`api` et le `worker`
écrivent en parallèle.

## Preuve pratique

PoC dans [poc/persistence/](../poc/persistence/). Les mêmes scénarios tournent sur chaque base, avec 8 workers
concurrents qui ont chacun leur connexion. Chaque scénario a un **contrôle naïf** qui doit échouer, pour prouver que
le test sait détecter le problème. Relance : `cd poc/persistence && ./run.sh` (une minute environ, seul Docker est
nécessaire).

Mesuré le 29/11/2026, deux exécutions complètes avec les mêmes conclusions :

| Critère | PostgreSQL | MySQL | MongoDB |
|---|---|---|---|
| **File : jobs traités 2 fois ou plus** (2000 jobs) | 0 | 0 | 0 |
| File : transactions annulées par deadlock | 0 | **4 451** en REPEATABLE READ (défaut), 0 en READ COMMITTED | 0 |
| Contrôle naïf (SELECT puis UPDATE) | 1 998 jobs traités plusieurs fois | 1 995 | 1 996 |
| **Dédup : runs en double** (500 occurrences, 8 polls qui se chevauchent) | 0 | 0 | 0 |
| Contrôle naïf (SELECT puis INSERT) | 6 en double | 15 | 3 |
| Insertion qui renvoie la ligne créée (`RETURNING`) | oui | **non** : `INSERT IGNORE` + nombre de lignes, et `IGNORE` masque aussi d'autres erreurs | sans objet |
| **Transaction sur plusieurs tables** | acceptée | acceptée | **refusée** sans replica set |
| **Sécurité : injection SQL `admin' -- `** par requête paramétrée | refusée | refusée | refusée |
| **Sécurité : injection d'opérateur `{"$ne": null}`** via l'usage normal du driver | refusée | refusée | **connexion sans mot de passe** |
| Contrôle : la même injection SQL par concaténation | contournée | contournée | sans objet |

Comment on a établi les résultats inattendus :
- **Deadlocks MySQL.** Le premier lancement a planté sur `ER_LOCK_DEADLOCK`. Hypothèse : en REPEATABLE READ, InnoDB pose des verrous d'intervalle sur l'index `(status, id)`. Preuve : même code, seule l'isolation change, 4 275 deadlocks contre 0 en READ COMMITTED.
- **Transactions MongoDB.** Refusées sur une instance seule, même avec `retryWrites=false`. La même transaction passe sur un replica set à un nœud. Elles sont donc possibles, au prix d'une configuration en plus.

### Couche d'accès

| Critère | Drizzle | Prisma |
|---|---|---|
| Prise de job `FOR UPDATE SKIP LOCKED` | API typée | **SQL brut obligatoire** (`$queryRaw`) |
| `ON CONFLICT DO NOTHING RETURNING` | API typée | API typée (`createManyAndReturn({ skipDuplicates: true })`) |
| Exactement une fois / dédup (même scénario) | 0 double / 0 double | 0 double / 0 double |
| `node_modules` en production | 20 Mo, 18 paquets | 347 Mo, 157 paquets |
| Image Docker du PoC | 307 Mo | 994 Mo |
| Binaire natif (`.node`) | aucun | aucun |
| Génération de code avant le build | non | oui (`prisma generate`) |

Prisma 7 n'a plus de moteur natif séparé (aucun fichier `.node` trouvé). Son poids vient d'ailleurs :
`@prisma/client` déclare `prisma` en dépendance *peer optionnelle*, et `npm explain prisma` montre qu'elle garde la
CLI (Prisma Studio, PGlite) dans l'image de production.

## Choix

**PostgreSQL 17 + Drizzle ORM.**

- **Toutes les garanties d'AREA avec les réglages par défaut** : file sans double traitement, dédup par `UNIQUE` + `ON CONFLICT DO NOTHING RETURNING` dans la même transaction que la création du run, transactions multi-tables, aucun piège d'isolation.
- **Pas d'injection via le driver** dès que la requête est paramétrée. Côté api, la validation durcie du contrat (voir [selection-back-end.md](selection-back-end.md)) empêche en plus qu'un objet atteigne la requête.
- **Drizzle** exprime les deux requêtes critiques du worker sans SQL brut, et reste léger.

Ce qu'on accepte en échange :
- `UPDATE … + 1` passe par un fragment `sql\`…\`` dans Drizzle ;
- un schéma relationnel et des migrations à maintenir, là où MongoDB n'en demanderait pas.

## Ce qui changerait le choix

| Si | Alors |
|---|---|
| L'équipe maîtrise déjà MySQL | MySQL est viable, à condition de passer la file en READ COMMITTED et de remplacer `RETURNING` par `INSERT IGNORE` + nombre de lignes |
| Le PoC « worker tué en plein run » (question de Daniel, voir [questions-architecture.md](questions-architecture.md)) montre un run perdu ou doublé | Revoir la transaction curseur + événement + run avant tout changement de base |
| ENG-ASYNC entre dans la sélection | Évaluer pg-boss au-dessus de PostgreSQL, sans changer de base |

## Non mesuré

- Le stockage JSON (JSONB contre JSON MySQL ou documents) et ses index.
- La cause de l'écart de vitesse entre MySQL et PostgreSQL (hypothèse non vérifiée : binlog et doublewrite activés par défaut). La vitesse n'est pas un critère décisif à l'échelle d'AREA.
