# PoC #108 : worker tué en plein run

Question d'architecture de Daniel ([questions-architecture.md](../../doc/questions-architecture.md)) : **une occurrence
ne lance qu'un run, et une réaction n'a pas son effet deux fois, même si le worker est tué en plein run ?** Le PoC
persistance ([poc/persistence](../persistence/)) prouvait la dédup et la prise de job, mais n'y tuait jamais de worker.

## Protocole

- Un workflow de **5 réactions** ; chacune a un **effet** chez un faux service, qui compte ce qu'il reçoit. Après
  l'effet, sa réponse tarde de 120 ms : un worker tué pendant ce délai a agi sans avoir pu l'enregistrer.
- **40 occurrences**, chacune **reçue deux fois** (un renvoi du service), enregistrées par la vraie fonction partagée
  `recordOccurrence` : on attend 40 jobs et **200 effets**.
- Le worker (4 jobs en parallèle) est **tué 4 fois par `SIGKILL`**, à un instant tiré au hasard en plein travail
  (graine fixe 108 : résultats reproductibles), relancé, puis laissé finir.
- Trois workers, tous sur la même file Postgres (`FOR UPDATE SKIP LOCKED`) :

| Mode | Ce qu'il fait |
|---|---|
| `naif` (contrôle) | Prend un job, appelle les 5 réactions, marque le job fini. Au redémarrage, relance depuis le début tout job resté « en cours ». |
| `area-sans-cle` | Le vrai moteur d'AREA ([src/engine/run.ts](../../apps/server/src/engine/run.ts)) : bail renouvelé avant chaque nœud, job abandonné repris (ENG-RETRY), **run repris** sans refaire les étapes déjà enregistrées. |
| `area` | Le même, et la **clé d'idempotence** de chaque appel est transmise au service, qui ne refait pas un appel déjà reçu (comme le `nonce` imposé de Discord). |

Code : [run.ts](run.ts) (scénario, faux service, comptage), [worker.ts](worker.ts) (les trois workers).

## Relancer (seul Docker est nécessaire)

```sh
./poc/worker-kill/run.sh     # environ 1 min, plus l'installation des dépendances au premier lancement
```

Il utilise le Postgres de `compose.yaml`, dans une base à part (`area_poc`), et écrit [results.md](results.md).

## Résultats (14/12/2026)

| Mode | Jobs (40 occurrences, chacune reçue 2 fois) | Jobs finis | Runs par job (max) | Effets reçus (200 attendus) | Effets en double | Effets manquants | Appels dédoublonnés par clé |
|---|---|---|---|---|---|---|---|
| naif | 40 | 40 | — | 268 | **20** | 0 | 0 |
| area-sans-cle | 40 | 40 | 1 | 216 | **16** | 0 | 0 |
| area | 40 | 40 | 1 | **200** | **0** | 0 | 16 |

Deux lancements identiques donnent les mêmes chiffres (une fois sur l'hôte, une fois par `run.sh`).

## Ce qu'on en conclut

1. **Une occurrence = un seul job, et un seul run.** Les 80 réceptions ne donnent que 40 jobs (dédup en base,
   `UNIQUE (node_id, external_id)`), et chaque job n'a qu'un run, même repris après 4 kills.
2. **Le contrôle naïf montre le problème** : relancer un job « depuis le début » refait les réactions déjà faites
   (68 effets en trop sur 200).
3. **Reprendre le run supprime presque tout** : les étapes enregistrées ne sont jamais refaites. Il reste **au plus un
   effet en double par nœud en cours au moment du kill** (ici 16 : 4 kills × 4 jobs en parallèle) : le service a agi,
   mais le worker est mort avant d'enregistrer l'étape. Aucun stockage côté worker ne peut fermer cette fenêtre.
4. **La clé d'idempotence la ferme** : le même appel repris porte la même clé (`run + nœud`), et le service ne le
   refait pas (16 appels reconnus). **0 effet en double, 0 manquant.**
5. Conséquence pour AREA : c'est **la combinaison** des trois qui évite tout effet en double : dédup en base pour
   les occurrences, reprise du run pour les étapes faites, clé d'idempotence pour l'étape en cours. Le troisième
   point dépend du service : Discord sait dédoublonner (`nonce` + `enforce_nonce`, pendant quelques minutes : d'où un
   bail court en production, 1 min), GitHub (`create_issue`) non, il reste donc « au moins une fois » pour l'étape en
   cours ([doc/eng-retry.md](../../doc/eng-retry.md)).

## Limites

- Faux service local : les vrais services ajoutent des pannes réseau, réessayées par ENG-RETRY sans changer la
  conclusion (même reprise).
- Le kill tombe surtout pendant le délai de réponse (le cas qui crée des doublons) : c'est voulu, c'est le cas à
  prouver. Un kill entre deux nœuds ne crée de doublon dans aucun mode d'AREA.
- Linux : `run.sh` lance le conteneur Node sur le réseau de l'hôte pour joindre Postgres.
