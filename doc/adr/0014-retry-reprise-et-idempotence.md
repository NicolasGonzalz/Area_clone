# ADR-0014 : Retry dans la file Postgres, reprise du run, clé d'idempotence

- **Date** : 14/12/2026
- **Statut** : Acceptée, implémentée (ENG-RETRY)
- **Décidé par** : Daniel (worker), après le PoC #108
- **S'appuie sur** : [ADR-0002](0002-moteur-noeuds-et-file-jobs.md) (file `jobs` séparée de l'historique)

## Pourquoi un ADR
ENG-RETRY touche au cœur du moteur : où vivent les nouveaux essais, et comment éviter qu'un essai refasse un effet
déjà fait (un message posté deux fois, une issue créée deux fois). C'est aussi la question d'architecture de Daniel.

## Contexte
Les réactions appellent des services tiers qui tombent en panne, limitent le débit ou répondent trop tard. Avant
cet ADR, une étape en échec faisait échouer tout le job, et un worker tué laissait son job « interrompu » pour de bon.
Le [PoC #108](../../poc/worker-kill/README.md) mesure ce qui se passe quand on relance naïvement un job depuis le début
après un kill : 68 effets en trop sur 200.

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet |
|---|---|---|
| Broker (RabbitMQ, Redis + BullMQ, pg-boss) | Un service de plus à déployer et superviser, ses propres délais et dead letter | Le sujet exige des retries sans broker ; la file Postgres sait déjà prendre un job une seule fois (`SKIP LOCKED`) |
| Retry immédiat dans le worker (boucle autour de l'appel) | Le job reste pris pendant toutes les attentes | Une voie bloquée pendant des minutes, et rien ne survit à un worker tué |
| Rejouer tout le job depuis le début | Simple : le job repasse `pending` | Refait les réactions déjà faites (PoC : 68 effets en trop) |
| **Remettre le job dans la file, reprendre SON run, clé d'idempotence par appel** | Le job repasse `pending` avec `run_at` futur ; l'essai suivant réutilise les étapes enregistrées et rappelle le service avec la même clé | Choisie |

## Décision
- **Où** : la table `jobs`. Un échec passager remet le job `pending` avec `run_at = now() + délai` ; le délai grandit
  (base × facteur^(essai − 1), plafonné). Tout est réglable par variables d'environnement, annoncé au démarrage.
- **Quoi** : seulement les erreurs passagères (délai dépassé, injoignable, indisponible, limite de débit, réponse
  illisible, worker interrompu). Les autres vont directement en dead letter : réessayer ne changerait rien.
- **Reprise** : le run d'un job reste ouvert entre deux essais. L'essai suivant le reprend et ne réexécute pas les
  étapes déjà réussies (leurs sorties sont relues dans `run_steps`).
- **Idempotence** : chaque appel à une réaction reçoit une clé stable `id du run : clé du nœud`, identique à chaque
  essai. Discord la reçoit comme `nonce` avec `enforce_nonce`.
- **Dead letter** : un job `failed` (hors annulation par désactivation) est la dead letter. `GET /dead-letters` la
  montre, `POST /dead-letters/{jobId}/replay` la remet dans la file en rouvrant le run.
- **Worker tué** : son bail (`locked_at`, renouvelé avant chaque nœud) expire au bout d'1 min ; la tâche d'entretien
  (toutes les 15 s) remet le job dans la file (`interrupted` est une erreur passagère) au lieu de le marquer perdu.
  Le bail est court pour que la reprise tombe dans la fenêtre où Discord reconnaît encore le nonce.
- **Une prise = un identifiant** (`jobs.claim_id`, tiré à chaque prise) : seul le worker qui le détient renouvelle le
  bail, écrit une étape (ligne du job verrouillée le temps de l'écriture) et clôt le job. Les tentatives (`attempts`)
  ne servent plus qu'à la politique, et un rejeu peut les remettre à zéro sans risque.

## Conséquences acceptées
- Un run peut rester `running` pendant l'attente d'un nouvel essai ; l'historique montre alors les essais ratés puis
  la réussite, dans le même run.
- Un service sans dédoublonnage (GitHub `create_issue`) reste « au moins une fois » pour l'étape en cours au moment
  exact d'un crash. Le PoC mesure cette fenêtre : un doublon par nœud en cours, sans clé ; zéro avec.
- Rejouer un job après une modification du workflow réutilise les sorties des étapes déjà faites, par clé de nœud,
  seulement si le nœud a gardé son service et son type.
- Discord ne retient un nonce que quelques minutes : un worker arrêté plus longtemps peut reposter le message en cours.

## Preuves
`apps/server/test/retry.test.ts` (politique, reprise, dead letter, worker tué, rejeu par l'API),
`apps/server/test/discord.test.ts` (nonce), [PoC #108](../../poc/worker-kill/README.md) (0 effet en double sur 200
avec 4 kills), et la reproduction en direct de [eng-retry.md](../eng-retry.md).
