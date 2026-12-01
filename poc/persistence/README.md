# PoC persistance : PostgreSQL vs MySQL vs MongoDB, puis Drizzle vs Prisma

Code exploratoire qui appuie le document de sélection persistance. Les scénarios testent ce dont AREA a
réellement besoin : **une file de runs où chaque job est traité exactement une fois**, **une occurrence externe
= un seul run** (dédup des hooks), une transaction couvrant plusieurs tables, et la résistance aux injections.

Chaque scénario a un **contrôle naïf** qui doit échouer : il prouve que le test est capable de détecter le
problème (exigence « distinguer une attaque tentée d'un scénario jamais exécuté » du sujet).

| Candidat | Image | Driver Node |
|---|---|---|
| PostgreSQL 17 | `postgres:17-alpine` | pg 8.23 |
| MySQL 8.4 (InnoDB), en REPEATABLE READ (défaut) et en READ COMMITTED | `mysql:8.4` | mysql2 3.24 |
| MongoDB 8.0, instance seule (défaut de `docker run mongo`) | `mongo:8.0` | mongodb 7.9 |

SQLite est écarté sans être codé : un seul écrivain à la fois, alors que l'api et le worker écrivent en parallèle.

Code : [bench/src/stores/](bench/src/stores/) (une implémentation par base, même interface [store.ts](bench/src/store.ts)),
[bench/src/run.ts](bench/src/run.ts) (scénarios), schémas dans [db/](db/).

## Relancer

```sh
cd poc/persistence
./run.sh                 # ~1 min ; écrit results/bench.md et results/orm.jsonl
docker compose down -v
```

## Résultats (29/11/2026, 16 cœurs, 15 Go, Docker 29.9, 8 workers avec chacun sa connexion)

### 1. File d'attente : 2000 jobs, 8 workers

| | PostgreSQL | MySQL (REPEATABLE READ) | MySQL (READ COMMITTED) | MongoDB |
|---|---|---|---|---|
| Mécanisme | `FOR UPDATE SKIP LOCKED` | `FOR UPDATE SKIP LOCKED` | `FOR UPDATE SKIP LOCKED` | `findOneAndUpdate` atomique |
| Jobs traités 2 fois ou plus | **0** | **0** | **0** | **0** |
| Transactions annulées puis rejouées (deadlock) | 0 | **4 451** | 0 | 0 |
| Durée | 1,5 s | 8,9 s | 2,7 s | 1,2 s |
| Contrôle naïf (SELECT puis UPDATE) : jobs traités 2 fois ou plus | 1 998 | 1 995 | 1 999 | 1 996 |

**Le deadlock MySQL, de l'hypothèse à la preuve.** Le premier lancement a planté sur `ER_LOCK_DEADLOCK`, sur
l'`UPDATE` d'un job déjà verrouillé par `SKIP LOCKED`. Hypothèse : en REPEATABLE READ, InnoDB pose des
verrous d'intervalle (gap locks) sur l'index `(status, id)`, et l'`UPDATE` de `status` déplace l'entrée dans
cet index, ce qui croise les verrous des autres workers. Preuve : même code, seule l'isolation change.
4 275 puis 4 451 deadlocks en REPEATABLE READ, **0** en READ COMMITTED (qui ne pose pas ces verrous). Le
résultat reste correct si on rejoue les transactions, mais MySQL demande de connaître ce piège et de changer
l'isolation par défaut. Postgres n'a pas de gap locks.

### 2. Déduplication : 500 occurrences vues par 8 polls qui se chevauchent

| | PostgreSQL | MySQL (RR) | MySQL (RC) | MongoDB |
|---|---|---|---|---|
| Mécanisme | `UNIQUE` + `INSERT … ON CONFLICT DO NOTHING RETURNING`, run créé dans la même transaction | `UNIQUE` + `INSERT IGNORE` + `affectedRows`, même transaction | idem | index unique + erreur E11000, **sans transaction** |
| Runs en double | **0** | **0** | **0** | **0** |
| Contrôle naïf (SELECT puis INSERT, sans contrainte) | 6 en double | 15 | 12 | 3 |

Les quatre tiennent la garantie grâce à la contrainte d'unicité. Deux différences comptent pour AREA :
- MySQL n'a pas de `RETURNING`, et `INSERT IGNORE` transforme aussi d'autres erreurs (troncature, type) en simples avertissements ;
- côté MongoDB, l'insertion de l'événement et celle du run sont deux écritures séparées (voir 3) : un worker tué entre les deux perd le run.

### 3. Transaction sur deux tables / collections

| PostgreSQL | MySQL | MongoDB instance seule | MongoDB replica set à 1 nœud |
|---|---|---|---|
| acceptée | acceptée | **refusée** (« This MongoDB deployment does not support retryable writes ») | acceptée |

Le refus persiste avec `retryWrites=false`. Les transactions MongoDB demandent un replica set, donc une
configuration de plus à maintenir dans le Docker Compose. Vérifié à la main (commande dans l'historique de ce PoC) :
`mongod --replSet rs0` puis `rs.initiate()`, et la même transaction passe.

### 4. Injection sur un login (identifiants de test, aucune donnée réelle)

Les corps sont passés par `JSON.parse`, comme une vraie requête HTTP : un champ peut donc être une chaîne **ou un objet**.

| Requête | Corps | PostgreSQL | MySQL | MongoDB |
|---|---|---|---|---|
| concaténation | `"username": "admin' -- "` | **contournée** | **contournée** | sans objet |
| paramétrée / filtre du driver | `"username": "admin' -- "` | refusé | refusé | refusé |
| paramétrée / filtre du driver | `"password": {"password": 1}` | refusé | refusé (mysql2 l'envoie comme `'[object Object]'`, vérifié avec `mysql.format`) | refusé |
| paramétrée / filtre du driver | `"password": {"$ne": null}` | refusé | refusé | **contournée** |

Les contrôles « bon mot de passe → connecté » et « mauvais → refusé » passent partout, dans
[results/bench.md](results/bench.md). Le point clé : **en SQL, les requêtes paramétrées suffisent ; en MongoDB,
l'usage normal du driver (sans concaténation) reste injectable** dès qu'un objet venant du client atteint le filtre.

### 5. Accès depuis Node : Drizzle 0.45 vs Prisma 7.10 (sur PostgreSQL)

Les deux requêtes critiques du worker ([orm/drizzle/src/main.ts](orm/drizzle/src/main.ts), [orm/prisma/src/main.ts](orm/prisma/src/main.ts)),
exécutées par le même scénario ([orm/scenario.mts](orm/scenario.mts)) :

| | Drizzle | Prisma |
|---|---|---|
| Prise de job `FOR UPDATE SKIP LOCKED` | API typée (`.for("update", { skipLocked: true })`) | **SQL brut obligatoire** (`$queryRaw`) |
| `ON CONFLICT DO NOTHING RETURNING` | API typée (`.onConflictDoNothing().returning()`) | API typée (`createManyAndReturn({ skipDuplicates: true })`) |
| Fragment SQL restant | `sql\`processed_count + 1\`` | aucun hors `$queryRaw` |
| Exactement une fois (2000 jobs) / dédup (500 occurrences) | 0 double / 0 double | 0 double / 0 double |
| Durée file / dédup | 2,0 s / 1,6 s | 4,6 s / 4,5 s |
| `node_modules` après `npm prune --omit=dev` | **20 Mo, 18 paquets** | **347 Mo, 157 paquets en prod** |
| Image | 307 Mo | 994 Mo |
| Binaire natif (`.node`) | 0 | 0 |
| Étape de génération de code | non | oui (`prisma generate`) |

Ce qu'on en tire :
- **Prisma 7 n'a plus de moteur natif séparé** : on a compté 0 fichier `.node`. L'argument « moteur séparé, plus opaque », souvent avancé contre Prisma, est donc **dépassé** en version 7.
- En revanche, `@prisma/client` déclare `prisma` en dépendance *peer optionnelle*, et `npm explain prisma` montre qu'elle garde la CLI (Prisma Studio, PGlite en WebAssembly…) dans l'image de production. Une image allégée demanderait un build multi-étapes (non fait ici).

## Fiches de preuve sécurité (format `sujet/area-security_evidence.pdf`)

**A. Injection d'opérateur MongoDB**
- **Scénario.** Un attaquant sans compte envoie `{"username":"admin","password":{"$ne":null}}` à un login dont le filtre est construit avec le corps de la requête. Cible : le compte `admin`. Sans protection : connexion sans mot de passe.
- **Reproduction.** `./run.sh`, tableau « Injection ».
- **Preuve observée.** « connecté en admin » sur MongoDB ; « refusé » sur PostgreSQL et MySQL pour le même corps.
- **Protection.** En SQL : requête paramétrée, la valeur reste une valeur. Pour le produit (PostgreSQL) : en plus, validation du type à l'entrée de l'api (schéma OpenAPI, cf. PoC back-end), donc un objet n'atteint jamais la requête.
- **Vérification.** Lignes « paramétrée / filtre du driver » : refusé sur PostgreSQL pour les trois charges.
- **Limites.** Le test n'utilise pas de mot de passe haché (le vrai produit utilisera argon2id) et ne couvre pas l'injection dans les références `{{ … }}` des workflows.

**B. Double exécution (exigence « une occurrence = exactement une exécution »)**
- **Scénario.** 8 workers concurrents prennent des jobs, et 8 polls qui se chevauchent voient les mêmes occurrences. Cible : l'intégrité des runs. Sans protection : actions exécutées plusieurs fois (mails envoyés en double…).
- **Reproduction.** `./run.sh`, tableaux 1 et 2.
- **Preuve observée.** Contrôle naïf : 1 998 jobs traités plusieurs fois et 6 runs en double sur PostgreSQL.
- **Protection.** `FOR UPDATE SKIP LOCKED` et `UNIQUE` + `ON CONFLICT DO NOTHING`, dans une transaction.
- **Vérification.** 0 job traité plusieurs fois, 0 run en double.
- **Limites.** Les workers sont des connexions concurrentes dans un seul processus, et aucun worker n'est tué en plein traitement : c'est l'objet du PoC « worker tué en plein run » (question de Daniel dans [doc/questions-architecture.md](../../doc/questions-architecture.md)).

## Non mesuré

- Le stockage JSON (JSONB contre JSON MySQL contre documents) et ses index ne sont pas comparés ici.
- **L'écart de vitesse MySQL / PostgreSQL n'est pas expliqué.** Hypothèse non vérifiée : binlog et doublewrite activés par défaut, donc plus d'écritures disque par commit.
- La performance n'est pas un critère décisif à l'échelle d'AREA. Les durées servent surtout à repérer un comportement anormal, comme les deadlocks.

## Lecture provisoire

- **PostgreSQL** tient toutes les garanties avec les réglages par défaut : file, dédup avec `RETURNING`, transactions, et pas de piège d'isolation.
- **MySQL** les tient aussi, mais demande de changer l'isolation pour la file, et n'a pas de `RETURNING`.
- **MongoDB** perd la transaction sans replica set et reste injectable via le driver.
- Côté accès, **Drizzle** couvre les deux requêtes critiques sans SQL brut et reste léger. **Prisma** fonctionne, mais exige du SQL brut pour la file et alourdit l'image.
