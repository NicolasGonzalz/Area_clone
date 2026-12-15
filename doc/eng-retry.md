# ENG-RETRY : retries et idempotence

Responsable : Daniel. Décision et alternatives : [ADR-0014](adr/0014-retry-reprise-et-idempotence.md). Preuve d'un
worker tué en plein run : [PoC #108](../poc/worker-kill/README.md).

> « Transient errors should recover without performing the same side effect four times. »

## La politique (annoncée avant tout échec)

| Réglage | Variable (`apps/server/.env`) | Par défaut |
|---|---|---|
| Tentatives au plus, la première comprise | `RETRY_MAX_ATTEMPTS` | 4 |
| Attente avant le 2e essai | `RETRY_BASE_DELAY_MS` | 30 000 ms |
| Facteur entre deux attentes | `RETRY_MULTIPLIER` | 2 |
| Attente maximale | `RETRY_MAX_DELAY_MS` | 600 000 ms |

Avec les valeurs par défaut : **4 tentatives, puis 30 s, 1 min, 2 min d'attente**. Le worker l'écrit au démarrage
(`docker compose logs worker`) :

```
worker : politique de retry : 4 tentatives au plus, attente avant chaque nouvel essai : 30 s, 1 min, 2 min (au-delà : dead letter, GET /dead-letters)
```

**Réessayé** (une erreur passagère, qui peut réussir sans que personne ne corrige rien) : `service_timeout`,
`interrupted` (worker tué), `database_error`, et tout code `*_unreachable`, `*_unavailable`,
`*_rate_limited`, `*_bad_response`. **Pas réessayé** (échouerait pareil) : config invalide, valeur absente, salon d'un
autre serveur, service non configuré ou refusé, bug de notre code (`internal_error`)… Le job va directement en dead letter. Code : [src/worker/retry.ts](../apps/server/src/worker/retry.ts).

## Où chaque critère s'observe

| Critère | Où le voir |
|---|---|
| Nouveaux essais automatiques, bornés, attentes croissantes, annoncés avant | Politique ci-dessus ; log de démarrage ; à chaque échec, `worker : job …, essai 1 en échec (discord_unreachable), nouvel essai dans 30 s`. Test : `test/retry.test.ts` (« remet le job dans la file avec un délai… », attentes 1 min puis 2 min) |
| Sans broker, sans ENG-ASYNC | La même table `jobs` : le job repasse `pending` avec `run_at` dans le futur ([src/worker/jobs.ts](../apps/server/src/worker/jobs.ts)) |
| Une REAction à effet protégée contre le doublon, mécanisme expliqué | Ci-dessous « Pourquoi l'effet n'a pas lieu deux fois ». Discord `send_message` envoie un `nonce` imposé ([src/services/discord.ts](../apps/server/src/services/discord.ts)) ; tests `retry.test.ts` (node_1 fait une seule fois en 3 essais) et `discord.test.ts` (même nonce à chaque essai) ; PoC #108 : 0 doublon |
| Travail épuisé gardé en dead letter, consultable et rejouable | `GET /dead-letters`, `POST /dead-letters/{jobId}/replay` (contrat `openapi.yaml`, essayables sur `/docs`) |
| Le correcteur corrige la cause et rejoue avec succès | Reproduction B ci-dessous ; test « liste le job épuisé ; une fois la cause corrigée, le rejeu le termine sans refaire node_1 » |
| Politique, tentatives et délais configurables | Les 4 variables ci-dessus (refusées au démarrage si invalides) |
| Comment retry, persistance et idempotence dépendent l'une de l'autre | Dernière section |

## Pourquoi l'effet n'a pas lieu deux fois

Trois mécanismes, chacun pour un cas :

1. **Une occurrence = un job** : `trigger_events UNIQUE (node_id, external_id)`. Un renvoi du service ou un poll
   rejoué ne crée pas de second job ([PoC persistance](../poc/persistence/README.md)).
2. **Un nouvel essai reprend SON run** : le run reste ouvert entre deux essais ; les étapes déjà réussies ne sont pas
   réexécutées, leurs sorties enregistrées sont réutilisées ([src/engine/run.ts](../apps/server/src/engine/run.ts)).
   Une réaction déjà faite ne repart donc jamais, ni au retry, ni au rejeu depuis la dead letter.
3. **La clé d'idempotence couvre l'étape en cours** : si le worker meurt après l'effet mais avant d'enregistrer
   l'étape, l'essai suivant rappelle le service avec **la même clé** (`id du run : clé du nœud`). Discord reçoit un
   `nonce` tiré de cette clé, avec `enforce_nonce` : il renvoie le message déjà posté au lieu d'en créer un second.
   Discord ne retient un nonce que **quelques minutes** : c'est pourquoi le bail d'un job est court (1 min, vérifié
   toutes les 15 s) et le premier nouvel essai rapide (30 s). Le job d'un worker tué est repris en 1 à 2 minutes.

Une prise de job a un identifiant tiré au hasard (`claim_id`) : un worker en retard, qui aurait perdu le job, ne
peut plus écrire d'étape ni clore le job, même après un rejeu.

Limites assumées :
- GitHub `create_issue` n'a pas de clé d'idempotence. Pour lui, l'étape en cours au moment exact d'un crash reste
  « au moins une fois » (le PoC mesure ce cas : un doublon par nœud en cours, sans clé).
- Si le worker reste arrêté plus longtemps que la fenêtre de Discord (redémarré après plusieurs minutes), le message en
  cours au moment du crash peut être posté une seconde fois.
- Un workflow modifié avant un rejeu : une étape déjà faite n'est réutilisée que si le nœud a gardé sa clé, son
  service et son type ; sinon elle est refaite.

## Reproduction

### A. Automatique
PostgreSQL lancé (`docker compose up -d postgres`), dans `apps/server` :
```
npx vitest run test/retry.test.ts
```
Puis le PoC, avec Docker seul : `./poc/worker-kill/run.sh`.

### B. En direct, sur le produit (vérifié le 14/12/2026 avec le vrai OpenWeather)
Un workflow qui appelle `get_weather` est activé (par exemple déclencheur Discord `new_message`, condition « le
message contient météo », puis `get_weather` et `send_message`), et la stack tourne (`docker compose up -d`).

1. **Provoquer une panne passagère** : le worker ne joint plus OpenWeather, le reste marche (délais de 5 s pour la démo) :
   ```
   docker compose -f compose.yaml -f compose.panne-meteo.yaml up -d worker
   ```
   Déclencher le workflow (écrire « météo ? »). `docker compose logs -f worker` montre :
   ```
   worker : job …, essai 1 en échec (weather_unreachable), nouvel essai dans 5 s
   worker : job …, essai 2 en échec (weather_unreachable), nouvel essai dans 10 s
   worker : job …, essai 3 en échec (weather_unreachable), nouvel essai dans 20 s
   worker : job … en dead letter après 4 essai(s) (weather_unreachable)
   ```
2. **Consulter la dead letter** : `GET /dead-letters` donne le job, son code, ses 4 tentatives et son run.
3. **Corriger la cause, puis rejouer** :
   ```
   docker compose up -d worker
   ```
   puis `POST /dead-letters/{jobId}/replay`. `GET /runs/{run_id}` montre le **même run**, terminé en `success` : 4
   étapes `get_weather` en échec, puis la réussite. Les étapes faites avant la panne (la condition) ne sont pas
   refaites, et le bot ne répond **qu'une fois**.

Avec curl, sur l'api (`localhost:8080`), une session mobile suffit :
```
TOKEN=$(curl -s localhost:8080/auth/token -H 'content-type: application/json' \
  -d '{"email":"<email>","password":"<mot de passe>"}' | sed -E 's/.*"token":"([^"]+)".*/\1/')
curl -s localhost:8080/dead-letters -H "authorization: Bearer $TOKEN"
curl -s -X POST localhost:8080/dead-letters/<job_id>/replay -H "authorization: Bearer $TOKEN"
curl -s localhost:8080/runs/<run_id> -H "authorization: Bearer $TOKEN"
```

## Comment retry, persistance et idempotence dépendent l'une de l'autre

- **Le retry a besoin de la persistance** : un nouvel essai n'est sûr que si on sait ce qui a déjà été fait. C'est la
  table `run_steps`, écrite après chaque nœud, qui le dit ; et c'est la table `jobs` (statut, `attempts`, `run_at`,
  `locked_at`) qui porte la file, les délais et le bail, sans broker. Un worker tué est rattrapé parce que son bail
  (`locked_at`, renouvelé avant chaque nœud) n'est plus renouvelé.
- **La persistance a besoin de l'idempotence** : écrire l'étape après l'appel laisse une fenêtre (l'effet a eu lieu,
  l'écriture non). Écrire avant ne la ferme pas (l'écriture a eu lieu, l'effet peut-être pas). Seul le service peut
  dire s'il a déjà reçu cet appel : d'où la clé stable, qui ne change pas d'un essai à l'autre.
- **L'idempotence a besoin du retry borné** : un appel qui échoue pour une raison définitive serait refait à l'infini
  sans borne ; la dead letter le garde pour qu'une personne corrige la cause, et le rejeu reprend le même run, donc
  les mêmes clés : il ne refait toujours pas ce qui a déjà eu lieu.
