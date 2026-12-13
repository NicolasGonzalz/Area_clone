# ADR-0002 : Moteur de workflows : nœuds à clé stable, file `jobs` séparée de l'historique

- **Date** : 01/12/2026
- **Statut** : Acceptée, implémentée : schéma, file, dédup et exécution des nœuds (`src/engine/run.ts`, tests `engine.test.ts`, `engine-rules.test.ts`, `worker-flow.test.ts`)
- **Décidé par** : Marin (schéma), Daniel (worker)
- **Remplace** : [ADR-0001](0001-workflow-jsonb-et-runs-file.md)

## Pourquoi un ADR
C'est le cœur du moteur : il décide comment « une occurrence = une seule exécution » est garanti, comment un
workflow se modifie sans casser ses références, et ce que le mobile peut afficher. C'est l'ADR « moteur de
workflow » demandé par ENG-ADR.

## Contexte
Voir les quatre problèmes de l'[ADR-0001](0001-workflow-jsonb-et-runs-file.md). Le sujet exige aussi plusieurs
réactions en chaîne (ex. GitHub → Gmail → Discord), une condition optionnelle, et un mapping `{{ … }}` entre étapes.

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet |
|---|---|---|
| Garder l'ADR-0001 (JSONB + `runs` = file) | Un seul `UPDATE` pour enregistrer un workflow. Mais la dédup dépend seulement du curseur, et modifier un workflow fait perdre son historique. | Les garanties du sujet ne seraient pas tenues par la base |
| Nœuds en lignes, mais références par position | Comme notre choix, avec `{{ 2.title }}` | Insérer une étape casse silencieusement les références |
| File dans Redis + BullMQ | Un conteneur de plus ; le job et l'événement ne sont pas dans la même transaction que la base | Deux sources de vérité à synchroniser (déjà écarté dans [benchmark.md](../benchmark.md)) |
| pg-boss | Une bibliothèque de file au-dessus de Postgres | Utile seulement si ENG-ASYNC est choisie ; `SKIP LOCKED` suffit aujourd'hui |

## Décision
- **`workflow_nodes`** : une ligne par étape, avec une `key` stable (`trigger`, `node_2`…) et une `position` pour l'ordre. Les références s'écrivent `{{ key.champ }}`. Un seul déclencheur par workflow : `CHECK ((kind = 'trigger') = (key = 'trigger'))` avec `UNIQUE (workflow_id, key)`. Au plus une condition : l'index unique partiel `one_condition_per_workflow`.
- **Une seule règle de dédup pour le polling et les webhooks** : `trigger_events` avec `UNIQUE (node_id, external_id)`, et `INSERT … ON CONFLICT DO NOTHING RETURNING`. Le job n'est créé que si une ligne revient, dans la même transaction. Le curseur ne sert qu'à limiter ce qu'on récupère.
- **`jobs`** = la file (`FOR UPDATE SKIP LOCKED`, `locked_at`, `attempts`). **`runs` + `run_steps`** = l'historique.
- **Job interrompu** : `running` depuis plus de 10 min → `failed` (`interrupted`). Ça marche avec plusieurs workers, sans tuer le job d'un worker vivant.
- **Historique conservé** : `run_steps.node_id` en `ON DELETE SET NULL`, avec une copie de `node_key`, `service` et `type`.

## Conséquences acceptées
- 5 tables au lieu de 2, et enregistrer un workflow demande de comparer les nœuds par `key`.
- Changer le service ou le type du déclencheur est refusé : il faut créer un nouveau workflow (son curseur et ses événements lui appartiennent).
- `trigger_events` grossit : purge des lignes de plus de 30 jours, à réévaluer après le MVP.

## Preuves
- [poc/persistence](../../poc/persistence/) : 0 doublon avec `UNIQUE` + `ON CONFLICT`, contre 6 pour le contrôle naïf.
- `apps/server/test/occurrences.test.ts` (dédup, concurrence, rollback), `jobs.test.ts` (prise, échec, interruption, purge), `db.test.ts` (contraintes).
- Détail des tables : [schema-db.md](../schema-db.md).
