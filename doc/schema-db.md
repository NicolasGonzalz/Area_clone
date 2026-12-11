# Schéma de la base de données

Schéma PostgreSQL 17 du back-end AREA, décidé le 01/12/2026. Il remplace le modèle de la section « persistance »
des documents précédents : le workflow est stocké en lignes `workflow_nodes`, et la file (`jobs`) est séparée de
l'historique (`runs`, `run_steps`).

Accès depuis le code : Drizzle ORM. Le SQL de la section 4 est la référence ; le schéma Drizzle doit le traduire
sans en changer le sens.

## 1. Rôle de la base

La base est **le seul lien entre les deux processus** du back-end :

- **`api`** (Fastify) : auth locale et OIDC, connexion OAuth2 aux services, CRUD des workflows validés à l'enregistrement, réception des webhooks, endpoints du mobile.
- **`worker`** : polling des déclencheurs, file de jobs, exécution des workflows, historique.

PostgreSQL sert aussi de **file d'attente** (`FOR UPDATE SKIP LOCKED`). Il n'y a ni Redis ni broker.

Le **catalogue des services** (actions, réactions, champs) vit dans le code TypeScript. La base ne stocke que des
identifiants (`service = 'github'`, `type = 'new_issue'`) qui pointent vers lui.

## 2. Vue d'ensemble

```
users ─┬─< sessions
       ├─< email_verifications
       ├─< oauth_states          (login OIDC ou connexion de service en cours, quelques minutes)
       ├─< oidc_exchange_codes   (code à usage unique du mobile)
       ├─< service_connections
       └─< workflows ─┬─< workflow_nodes ─┬── trigger_states        (trigger en polling)
                      │                    ├── webhook_subscriptions (trigger en webhook)
                      │                    └─< trigger_events ──── jobs   (1 occurrence = 1 job)
                      ├─< jobs ──< runs ──< run_steps
                      └─< runs
```

Exemple : « quand une issue est créée sur GitHub, j'envoie un mail et je poste sur Discord ».

| `key` | `position` | `kind` | `service` / `type` | `config` |
|---|---|---|---|---|
| `trigger` | 1 | trigger | `github` / `new_issue` | `{ "repo": "x/y" }` |
| `node_2` | 2 | reaction | `gmail` / `send_mail` | `{ "subject": "{{ trigger.title }}" }` |
| `node_3` | 3 | reaction | `discord` / `send_message` | `{ "channel_id": "…", "content": "Issue : {{ trigger.url }}" }` |

Les références s'écrivent `{{ key.champ }}`. La `key` est stable : insérer une étape change les `position`, jamais
les `key`, donc les références ne pointent jamais vers le mauvais nœud.

## 3. Décisions

| Sujet | Décision | Pourquoi |
|---|---|---|
| Dédup | Une seule table `trigger_events`, `UNIQUE (node_id, external_id)`, pour le polling **et** les webhooks. `jobs.event_id UNIQUE`. | La base garantit « une occurrence = une exécution », même si le curseur est imparfait ou si le service renvoie un événement. Mécanisme prouvé par [poc/persistence](../poc/persistence/) (0 doublon, contre 6 pour le contrôle naïf). |
| Purge des événements | Les `trigger_events` de plus de **30 jours** sont supprimés une fois par jour. `jobs.event_id` est en `ON DELETE SET NULL`. **À réévaluer après le MVP** (taille de la table, délai réel des renvois). | Les renvois arrivent en minutes ou en heures, jamais un mois après. La purge ne touche pas à l'historique. |
| Timeout des appels aux services | **10 s** par appel, imposé par `callService` (`src/services/call.ts`) : le signal transmis au service annule sa requête, et l'appel rend la main à l'échéance même si le service l'ignore (`service_timeout`). | Borne la durée d'un job : au plus 50 nœuds × 10 s ≈ 8 min. |
| Job interrompu | Toutes les minutes, un job `running` depuis plus de **10 min** (`locked_at`) passe `failed` (`interrupted`). | Fonctionne avec plusieurs workers, sans tuer le job d'un worker vivant. Le seuil est au-dessus de la durée maximale d'un job. |
| Comptes par service | **Un seul** par utilisateur : `UNIQUE (user_id, service)`. | Pas d'ambiguïté sur le compte à utiliser, moins de cas d'erreur. Limite assumée : impossible de lier deux comptes GitHub. |
| Modifier un workflow | Tout est modifiable **sauf le service ou le type du déclencheur** : pour ça, on crée un nouveau workflow. Les nœuds sont mis à jour par `key`, pas supprimés puis recréés. | Le curseur et les événements appartiennent au déclencheur. Le trigger n'étant jamais supprimé, ses jobs et runs restent. |
| Historique | `run_steps.node_id` en `ON DELETE SET NULL`, avec une copie de `node_key`, `service` et `type`. | Supprimer une réaction ne fait pas perdre l'historique de ses exécutions. |
| Connexion révoquée | Refresh refusé → `service_connections.status = 'revoked'` et désactivation des workflows qui l'utilisent, dans la même transaction. | Un workflow ne doit pas échouer à chaque poll pendant des jours. |
| Secrets | `access_token`, `refresh_token` et `webhook_subscriptions.secret` sont chiffrés (AES-256-GCM, clé en variable d'environnement). `extra` ne contient que des données non secrètes (ex. `guild_id` Discord). Les clés globales (bot Discord, OpenWeather) sont en variables d'environnement, jamais en base. | Ce qu'un dump de la base révèle est limité (SEC-CRYPTO). |
| Services | 6 services : GitHub, Gmail, Google Calendar, Spotify, Discord (OAuth2) et Météo (clé API). Chacun a au moins une Action et une REAction. A = 8, R = 6. | Le sujet exige S ≥ 5 dont au moins la moitié en OAuth2, une Action et une REAction par service, et A + R ≥ 10. |
| Identité | L'email sert de nom d'utilisateur. `oidc_provider` + `oidc_sub`, `email_verified_at`, tables `email_verifications` et `sessions`. | Le sujet demande une authentification locale (nom d'utilisateur et mot de passe) et OIDC. Un `sub` n'est unique que chez son fournisseur. |
| Sessions | Jeton opaque haché dans `sessions`. **Web** : cookie `area_session` (HttpOnly, Secure, SameSite=Lax) + vérification de l'en-tête `Origin` sur POST/PUT/DELETE. **Mobile** : `Authorization: Bearer`. | Révocable immédiatement. Le cookie HttpOnly met le jeton hors de portée d'une faille XSS ; `Origin` protège du CSRF. |
| Conditions d'utilisation | `users.terms_accepted_at` et `users.terms_version`, obligatoires. Case cochée à l'inscription, ou avant le bouton « Se connecter avec Google ». | Preuve RGPD : quand, et quelle version. Un compte ne peut pas exister sans conditions acceptées. |
| Login OIDC | État en cours dans `oauth_states` (`state` haché, PKCE vers le fournisseur, `nonce`). L'adresse de retour est choisie par le serveur selon le client, jamais par l'appelant. **Web** : cookie temporaire qui lie le login au navigateur. **Mobile** : PKCE entre l'app et le serveur, puis code à usage unique (`oidc_exchange_codes`) échangé contre la session. | Callback non sollicité ou rejoué refusé, code intercepté inutilisable, aucune redirection ouverte, jeton jamais dans une URL (SEC-AUTH). |

## 4. SQL de référence

Vérifié sur PostgreSQL 17 le 01/12/2026 : le schéma se crée, et chaque contrainte refuse un cas invalide (voir
section 6).

```sql
CREATE TYPE node_kind         AS ENUM ('trigger', 'condition', 'reaction');
CREATE TYPE node_branch       AS ENUM ('then', 'else');
CREATE TYPE connection_status AS ENUM ('active', 'revoked');
CREATE TYPE job_status        AS ENUM ('pending', 'running', 'done', 'failed');
CREATE TYPE run_status        AS ENUM ('running', 'success', 'failed');
CREATE TYPE step_status       AS ENUM ('success', 'failed');
CREATE TYPE oauth_purpose     AS ENUM ('login', 'connection');
CREATE TYPE client_kind       AS ENUM ('web', 'mobile');

-- ===== Identité =====

CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             text NOT NULL UNIQUE,
  email_verified_at timestamptz,                 -- NULL = compte local pas encore confirmé
  password_hash     text,                        -- argon2id, NULL pour un compte OIDC
  oidc_provider     text,                        -- ex. 'google'
  oidc_sub          text,                        -- unique seulement chez son fournisseur
  terms_accepted_at timestamptz NOT NULL,        -- preuve RGPD : date d'acceptation des conditions
  terms_version     text NOT NULL,               -- et version acceptée
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (oidc_provider, oidc_sub),
  CHECK ((oidc_provider IS NULL) = (oidc_sub IS NULL)),
  CHECK (password_hash IS NOT NULL OR oidc_sub IS NOT NULL)
);

-- Jeton du mail de confirmation : seul son hash est stocké.
CREATE TABLE email_verifications (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

-- Jeton de session opaque (Bearer), stocké haché : une fuite de la base ne donne aucune session.
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

-- Login OIDC ou connexion d'un service en cours, entre /authorize et /callback (quelques minutes).
CREATE TABLE oauth_states (
  state_hash            text PRIMARY KEY,                      -- SHA-256 du `state` envoyé au fournisseur
  purpose               oauth_purpose NOT NULL,
  provider              text NOT NULL,                         -- 'google' (login) ou id du service (connexion)
  client                client_kind NOT NULL,
  code_verifier         text NOT NULL,                         -- PKCE entre le serveur et le fournisseur
  nonce                 text,                                  -- OIDC : lie le jeton d'identité à cette demande
  user_id               uuid REFERENCES users ON DELETE CASCADE,  -- connexion : qui connecte le service
  accepted_terms        boolean NOT NULL DEFAULT false,        -- login : case cochée avant le bouton
  browser_binding_hash  text,                                  -- web : hash du cookie temporaire de /authorize
  client_code_challenge text,                                  -- mobile : PKCE entre l'app et le serveur
  client_state          text,                                  -- mobile : state de l'app, renvoyé tel quel
  expires_at            timestamptz NOT NULL,
  CHECK ((purpose = 'connection') = (user_id IS NOT NULL)),
  CHECK ((purpose = 'login') = (nonce IS NOT NULL)),
  CHECK (purpose = 'login' OR NOT accepted_terms),
  CHECK ((client = 'web') = (browser_binding_hash IS NOT NULL)),
  CHECK ((client = 'mobile') = (client_code_challenge IS NOT NULL)),
  CHECK (client = 'mobile' OR client_state IS NULL)
);
CREATE INDEX oauth_states_expires_at ON oauth_states (expires_at);

-- Code à usage unique remis au mobile après un login OIDC, échangé contre une session (DELETE … RETURNING).
CREATE TABLE oidc_exchange_codes (
  code_hash      text PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  code_challenge text NOT NULL,                                -- n'accepte que le code_verifier correspondant
  expires_at     timestamptz NOT NULL
);
CREATE INDEX oidc_exchange_codes_expires_at ON oidc_exchange_codes (expires_at);

CREATE TABLE service_connections (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  service         text NOT NULL,
  status          connection_status NOT NULL DEFAULT 'active',
  access_token    text NOT NULL,                 -- chiffré
  refresh_token   text,                          -- chiffré, NULL si le service n'en donne pas
  expires_at      timestamptz,                   -- NULL si le jeton n'expire pas
  scopes          text[] NOT NULL,
  extra           jsonb,                         -- données NON secrètes propres au service (ex. guild_id Discord)
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, service)
);

-- ===== Workflows =====

CREATE TABLE workflows (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  name       text NOT NULL,
  enabled    boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workflow_nodes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id uuid NOT NULL REFERENCES workflows ON DELETE CASCADE,
  key         text NOT NULL,                     -- nom stable : {{ key.champ }}
  position    integer NOT NULL,                  -- ordre d'exécution seulement
  kind        node_kind NOT NULL,
  branch      node_branch,                       -- NULL avant la condition, 'then' ou 'else' après
  service     text,
  type        text,
  config      jsonb NOT NULL,
  UNIQUE (workflow_id, key),
  UNIQUE (workflow_id, position),
  CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  CHECK ((kind = 'trigger') = (key = 'trigger')),     -- un seul trigger par workflow
  CHECK ((kind = 'trigger') = (position = 1)),
  CHECK (kind = 'reaction' OR branch IS NULL),
  CHECK ((kind = 'condition' AND service IS NULL AND type IS NULL)
      OR (kind <> 'condition' AND service IS NOT NULL AND type IS NOT NULL))
);
CREATE UNIQUE INDEX one_condition_per_workflow ON workflow_nodes (workflow_id) WHERE kind = 'condition';

-- ===== Détection des occurrences =====

CREATE TABLE trigger_states (
  node_id      uuid PRIMARY KEY REFERENCES workflow_nodes ON DELETE CASCADE,
  cursor       jsonb,                            -- NULL = premier poll (baseline, sans déclenchement)
  next_poll_at timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trigger_states_due ON trigger_states (next_poll_at);

CREATE TABLE webhook_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id     uuid NOT NULL UNIQUE REFERENCES workflow_nodes ON DELETE CASCADE,
  service     text NOT NULL,
  external_id text NOT NULL,                     -- id du webhook chez le service, pour le supprimer
  secret      text NOT NULL,                     -- chiffré, vérifie la signature des appels reçus
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Une ligne par occurrence, qu'elle vienne du polling ou d'un webhook. La dédup, c'est le UNIQUE.
CREATE TABLE trigger_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id     uuid NOT NULL REFERENCES workflow_nodes ON DELETE CASCADE,
  external_id text NOT NULL,                     -- id du mail, de l'issue, du message, date météo…
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (node_id, external_id)
);
CREATE INDEX trigger_events_received_at ON trigger_events (received_at);   -- pour la purge

-- ===== Exécution =====

CREATE TABLE jobs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id uuid NOT NULL REFERENCES workflows ON DELETE CASCADE,
  event_id    uuid UNIQUE REFERENCES trigger_events ON DELETE SET NULL,   -- 1 occurrence = 1 job ; NULL après purge
  payload     jsonb NOT NULL,                    -- sorties du trigger, lues par {{ trigger.champ }}
  status      job_status NOT NULL DEFAULT 'pending',
  run_at      timestamptz NOT NULL DEFAULT now(),
  locked_at   timestamptz,                       -- quand un worker l'a pris
  attempts    integer NOT NULL DEFAULT 0,        -- compté seulement : le rejeu relève d'ENG-RETRY
  error       text,                              -- code de l'échec (`interrupted`, `database_error`…), NULL sinon
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'running') = (locked_at IS NOT NULL))
);
CREATE INDEX jobs_pending ON jobs (run_at)    WHERE status = 'pending';
CREATE INDEX jobs_running ON jobs (locked_at) WHERE status = 'running';

CREATE TABLE runs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id uuid NOT NULL REFERENCES workflows ON DELETE CASCADE,
  job_id      uuid NOT NULL REFERENCES jobs ON DELETE CASCADE,
  status      run_status NOT NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE TABLE run_steps (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id   uuid NOT NULL REFERENCES runs ON DELETE CASCADE,
  node_id  uuid REFERENCES workflow_nodes ON DELETE SET NULL,   -- NULL si le nœud a été supprimé depuis
  node_key text NOT NULL,                        -- copies : l'historique reste lisible
  service  text,
  type     text,
  position integer NOT NULL,                     -- ordre d'exécution dans le run, à partir de 1
  status   step_status NOT NULL,
  input    jsonb,                                -- config après résolution des {{ }}
  output   jsonb,
  error    text,
  started_at  timestamptz NOT NULL,
  finished_at timestamptz NOT NULL,
  UNIQUE (run_id, position),
  CHECK ((status = 'failed') = (error IS NOT NULL))
);
```

## 5. Flux

### Polling (Gmail, Google Calendar, Spotify, Discord, Météo)

Code : `src/worker/polling.ts`.

1. Le worker prend les `trigger_states` dus (`next_poll_at <= now()`, workflow activé) avec `FOR UPDATE SKIP LOCKED`, et pose un **bail** dans la même transaction courte (`next_poll_at = now() + 2 min`) : deux workers ne pollent jamais le même nœud en même temps, et aucune transaction ne reste ouverte pendant l'appel au service.
2. Il appelle le service avec le `cursor` (timeout de 10 s, `callService`). Le curseur est lu en texte (`cursor::text`) puis décodé : Drizzle relit une valeur jsonb texte comme du JSON, et le curseur Discord `"1579927550434480233"` reviendrait en nombre arrondi.
3. **Premier poll** (`cursor` NULL) : il enregistre seulement le curseur actuel, **sans déclencher**. Sinon, activer un workflow rejouerait tout l'historique de la boîte mail.
4. Sinon, dans **une seule transaction** :
   - mise à jour de `cursor` et de `next_poll_at` (intervalle de l'action : 15 s pour Discord, 30 min pour Météo, 1 min par défaut), **seulement si le curseur est toujours celui lu à la prise** : nœud supprimé, workflow désactivé ou autre worker passé entre-temps, rien n'est écrit ;
   - pour chaque élément, l'un après l'autre, `recordOccurrence` : `INSERT INTO trigger_events … ON CONFLICT DO NOTHING RETURNING id`, puis `INSERT INTO jobs (…, event_id, payload)` si une ligne revient.
5. Un service en échec (ou trop lent) ne bloque pas les autres : l'erreur est journalisée, le curseur ne bouge pas, et le nœud est repollé à l'intervalle suivant. Un service inconnu ou une config devenue invalide : nœud mis de côté une heure.

### Webhook (GitHub)

1. L'`api` vérifie la signature avec `webhook_subscriptions.secret`. Si elle est invalide : 401, rien n'est écrit.
2. Même insertion qu'au polling (`trigger_events` puis `jobs`), dans une transaction : la fonction partagée `recordOccurrence` (`src/triggers/occurrences.ts`). Elle lit le workflow du job dans `workflow_nodes`, et retire le caractère NUL, que Postgres refuse.
3. Réponse 2xx dans tous les cas, un doublon n'étant pas une erreur.

### Exécution d'un job

1. Prise : `SELECT … FROM jobs WHERE status = 'pending' AND run_at <= now() ORDER BY run_at LIMIT 1 FOR UPDATE SKIP LOCKED`, puis `status = 'running'`, `locked_at = now()`, `attempts + 1`, et commit.
2. Si le workflow a été désactivé entre-temps : job `failed` (`workflow_disabled`), aucun run. Sinon, création du `runs` (`running`), puis exécution des nœuds par `position` (code : `src/engine/run.ts`) :
   - **Références** : résolution des `{{ key.champ }}` depuis `payload` (pour `trigger`) et depuis les `output` des étapes précédentes (`src/workflows/references.ts`, le même module que la validation de l'api). C'est une substitution de données uniquement, jamais une évaluation de code. Si une valeur manque, l'étape échoue avec `missing_value`.
   - **Config revalidée** après résolution par le schéma du nœud (`invalid_config`), puis appel du service par `callService` (10 s, `service_timeout`). La sortie doit être un objet de valeurs simples (`invalid_output`).
   - **Condition** (`src/engine/condition.ts`) : `exists` = valeur présente et non vide ; `equals` = texte exact, ou égalité numérique si la valeur lue est un nombre ; `contains` = sans tenir compte des majuscules ni des accents ; `greater_than` = comparaison numérique stricte, avec la même lecture des nombres que la validation de l'api (`condition_not_a_number` sinon). Une valeur absente fait échouer (`missing_value`), sauf avec `exists`. Ensuite, on ne suit que les nœuds de la branche choisie ; une branche vide ne fait rien.
   - **Historique** : chaque nœud exécuté, condition comprise, écrit un `run_steps` (`position`, `input`, `output`, `error`, heures de début et de fin). Le caractère NUL est retiré de tout ce qui est écrit.
   - **Vérification par service** (`authorize`) : point d'accroche prévu pour la vérification Discord à l'exécution (section 6). **Pas encore branché** dans `src/worker/main.ts` : à faire avec #128, avant toute ouverture à d'autres utilisateurs que l'équipe.
3. Fin, en une transaction : `runs` (`success` ou `failed`), `jobs` (`done` ou `failed`) et `locked_at = NULL`. Le run s'arrête à la première étape en échec. La mise à jour du job ne s'applique que s'il est encore `running` avec le même `attempts` : un worker en retard n'écrase jamais une autre tentative. Un job `failed` ferme aussi son run s'il est resté `running`.

**Code d'erreur du job** (`jobs.error`) : jamais le message brut d'une erreur, qui peut contenir la requête SQL et ses paramètres (un jeton, le contenu d'un mail). Seules les erreurs levées par notre code (`JobError`) gardent leur code (`job_error` si ce code est vide) ; une erreur de requête devient `database_error`, toute autre erreur `internal_error`.

**Parallélisme** : le worker fait tourner `WORKER_CONCURRENCY` voies indépendantes. Chaque voie enchaîne les jobs et attend `WORKER_INTERVAL_MS` quand la file est vide : un job lent n'occupe que sa voie. Une erreur de la base est journalisée et la voie réessaie, sans arrêter le worker ni les jobs des autres voies.

### Tâches périodiques du worker

Elles tournent dans une boucle à part des voies de jobs : un job lent ne les retarde pas.

- **Toutes les minutes** : les jobs `running` avec `locked_at < now() - interval '10 minutes'` passent `failed` (`jobs.error = 'interrupted'`), et leur run passe `failed`. `runs` n'a pas de colonne d'erreur : la cause est sur le job.
- **Une fois par jour** : `DELETE FROM trigger_events WHERE received_at < now() - interval '30 days'`.
- **À ajouter** : supprimer les lignes expirées de `oauth_states` et `oidc_exchange_codes` (`expires_at < now()`). Elles sont déjà refusées à l'usage ; la purge ne fait que libérer la place.

### Activer, désactiver, modifier un workflow

- **Activer** : pour un trigger en webhook, création du webhook chez le service et ligne `webhook_subscriptions`. Pour un trigger en polling, ligne `trigger_states` avec `cursor = NULL`. Puis `enabled = true`. Si le webhook ne peut pas être créé, l'activation échoue entièrement.
- **Désactiver** : suppression du webhook chez le service, des lignes `webhook_subscriptions` et `trigger_states`, puis `enabled = false`. Une réactivation repart d'un nouveau baseline.
- **Modifier** : les nœuds sont mis à jour par `key` (ajout, modification, suppression). Changer le `service` ou le `type` du trigger est refusé : il faut créer un nouveau workflow.

### Connexion d'un utilisateur

- **Inscription locale** : `accepted_terms` doit valoir `true` ; le compte est créé avec `terms_accepted_at = now()` et la version courante des conditions, puis le mail de confirmation est envoyé.
- **Login local** : web → `POST /auth/login` (cookie posé, jeton jamais dans la réponse) ; mobile → `POST /auth/token` (jeton dans la réponse).
- **Login OIDC, web** : `/authorize?client=web` crée une ligne `oauth_states` et pose un cookie temporaire. Au callback, le `state` haché doit exister, ne pas être expiré, et correspondre au cookie du navigateur ; la ligne est supprimée (usage unique). Si le compte doit être créé, `accepted_terms` doit être vrai. Le cookie de session est posé, puis redirection vers le site.
- **Login OIDC, mobile** : `/authorize?client=mobile&code_challenge=…` ; au callback, un code à usage unique est créé dans `oidc_exchange_codes` et l'app est renvoyée vers `area://auth/callback?code=…`. `POST /auth/oidc/exchange` supprime le code (`DELETE … RETURNING`) seulement s'il n'est pas expiré et si `SHA-256(code_verifier)` correspond, puis crée la session.
- **Pas de liaison automatique** : un login OIDC dont l'email appartient déjà à un compte local est refusé (`email_taken`).

### Jetons OAuth2

Avant un appel, si `expires_at` est proche, le worker rafraîchit le jeton et met à jour la ligne. Si le refresh est
refusé, dans une seule transaction : la connexion passe `revoked`, les workflows qui utilisent ce service sont
désactivés, et l'étape échoue avec une erreur explicite.

## 6. Ce que la base garantit, et ce que l'api doit vérifier

**Garanti par la base** (vérifié sur PostgreSQL 17 le 01/12/2026, un cas invalide par contrainte) :

| Règle | Vérification |
|---|---|
| Un seul trigger, en position 1, de clé `trigger` | 2e trigger et réaction nommée `trigger` refusés |
| Au plus une condition, sans service ni branche | 2e condition, condition avec service, condition avec branche refusées |
| Un compte a au moins un moyen de connexion, `oidc_sub` va avec `oidc_provider` | les deux cas refusés |
| Une occurrence ne crée qu'un événement | second `INSERT … ON CONFLICT DO NOTHING RETURNING` : 0 ligne |
| Un job `running` a toujours un `locked_at` | refusé sinon |
| La purge garde jobs et runs | après suppression de l'événement : job et run présents, `event_id` NULL |
| Supprimer une réaction garde son historique | `run_steps` présent, `node_id` NULL, `node_key` et `service` conservés |
| Un compte a toujours accepté les conditions | utilisateur sans `terms_accepted_at` refusé (07/12/2026) |
| Un login web est lié au navigateur, un login mobile a son PKCE, une connexion de service a son utilisateur | les trois cas incomplets refusés (07/12/2026) |
| Un code d'échange mobile ne sert qu'une fois | second `DELETE … RETURNING` : 0 ligne (07/12/2026) |

**Vérifié par l'`api` à l'enregistrement** (workflow invalide refusé, rien n'est écrit) :

- au moins une réaction ;
- les `position` se suivent, et toutes les réactions après la condition ont une `branch` ;
- `service` et `type` existent dans le catalogue, et `config` respecte le schéma zod du nœud ;
- chaque `{{ key.champ }}` pointe vers un nœud **précédent** qui **déclare** ce champ, et jamais vers un nœud de l'autre branche (un nœud `else` ne peut pas lire un nœud `then`) ;
- le service ou le type du trigger n'a pas changé (en modification) ;
- **Discord** : le `channel_id` appartient au serveur (`guild_id`) de l'utilisateur. Le bot étant présent sur les serveurs de tous les utilisateurs, sans cette vérification un utilisateur pourrait lire ou poster dans le salon d'un autre. Trois règles en découlent : `channel_id` est **littéral**, une référence `{{ }}` y est refusée (sinon le vrai salon n'est connu qu'à l'exécution ; fait, `literalParams`) ; le `guild_id` renvoyé par `GET /channels/{id}` doit être **égal** à celui de la connexion (un salon privé avec le bot n'a pas de `guild_id` : refusé) ; la même vérification est **refaite par le worker avant chaque appel**, car l'utilisateur peut quitter le serveur ou reconnecter Discord sur un autre après l'enregistrement. **État au 11/12/2026 : ni la vérification à l'enregistrement ni celle de l'exécution ne sont faites** (#128). Le worker a le point d'accroche (`authorize`, pour le moteur et le polling), pas encore branché. Tant que ce n'est pas fait, n'importe quel compte peut lire ou écrire dans un salon d'un autre serveur où se trouve le bot : l'instance ne doit pas être ouverte à d'autres utilisateurs que l'équipe. Le service revalide aussi le format du salon avant chaque requête (`discord_invalid_channel`) ;
- **boucles évidentes** refusées : « nouvelle issue sur le dépôt X → créer une issue sur X », « mail reçu → envoyer un mail à soi-même ». (Pas besoin pour Discord : le bot ignore ses propres messages.)

## 7. Particularités des services

**À vérifier dans la documentation officielle de chaque API au moment de coder l'intégration.** Ces points viennent
de la connaissance des API, pas d'un test.

| Service | Auth | Actions | REActions | Dédup (`external_id`) et `config` |
|---|---|---|---|---|
| GitHub | OAuth2 (OAuth App : jetons sans expiration ni refresh, `refresh_token` et `expires_at` NULL) | `new_issue`, `new_push` par **webhook** (URL publique nécessaire, tunnel en local) | `create_issue` | Id de l'issue, ou sha du commit pour un push. `config` : dépôt. Un webhook par nœud (`webhook_subscriptions`). |
| Gmail | OAuth2 Google (refresh token seulement au premier consentement avec `access_type=offline` ; accès d'1 h ; en mode test, refresh tokens valables 7 jours) | `new_mail` par polling, curseur `historyId` | `send_mail` | Id du message. Le `historyId` expire après un certain temps : si le curseur n'est plus valide, nouveau baseline. |
| Google Calendar | OAuth2 Google, même application Google que Gmail mais **connexion séparée** (`service = 'google_calendar'`, scope Calendar) | `event_starting_soon` par polling (événements qui commencent dans les N prochaines minutes) | `create_event` | Id de l'événement + heure de début : un événement déplacé redéclenche, c'est voulu. `config` : agenda, N minutes ; titre, début, durée pour la réaction. |
| Spotify | OAuth2 (en mode développement, utilisateurs ajoutés à la main) | `track_liked` par polling | `add_to_playlist` | Id du titre : un titre retiré puis reliké ne redéclenche pas (limite assumée). `config` : playlist pour la réaction. |
| Discord | **Bot unique** : jeton du bot en variable d'environnement (`DISCORD_BOT_TOKEN`). L'utilisateur l'invite sur son serveur par OAuth2 (scopes `bot identify` : son token l'identifie, le bot agit). `guild_id` dans `extra`. « Message Content Intent » activé. | `new_message` par polling (`GET /channels/{id}/messages?after=`), curseur = id du dernier message lu. Premier poll : curseur = message le plus récent (ou `0` si le salon est vide : tout message posté ensuite sera lu). Un message de forme inattendue est ignoré sans bloquer le salon. Sorties : `content`, `author`, `author_id`, `message_id`, `channel_id`, `timestamp`. | `send_message` (sorties `message_id`, `channel_id`), avec `allowed_mentions` vide : un texte venu d'un autre service ne peut notifier personne (`@everyone`, `@here`, rôles, membres). Sur un 429, attend le délai demandé (5 s au plus) et réessaie une fois. | Id du message. Sont ignorés : les messages des bots (dont le nôtre, sinon boucle) et des webhooks, les messages système, ceux sans texte. Le curseur avance quand même sur eux. `config` : `channel_id` (identifiant numérique), qui **doit appartenir au `guild_id` de l'utilisateur** (section 6, vérifié par l'api), et `content` (2000 caractères au plus, pas seulement des espaces) pour la réaction. Codes d'erreur : `discord_not_configured`, `discord_invalid_channel`, `discord_bad_request`, `discord_unauthorized`, `discord_forbidden`, `discord_channel_not_found`, `discord_rate_limited`, `discord_unavailable`, `discord_unreachable`, `discord_bad_response`. |
| Météo (OpenWeather) | Clé API unique en variable d'environnement (`OPENWEATHER_API_KEY`), **pas** de `service_connections` | `rain_tomorrow` (pluie prévue le lendemain, API de prévisions) et `temp_above` (température actuelle au-dessus d'un seuil), par polling | `get_weather` (produit `city`, `temp`, `description`, `humidity` pour les étapes suivantes) | Date concernée (`2026-12-09`), en heure locale de la ville : un seul déclenchement par jour et par nœud. `config` : ville, seuil pour `temp_above`, langue (`fr` par défaut). Deux actions plutôt qu'une action avec un paramètre « condition » : chaque formulaire n'a que des champs utiles, et le JSON Schema publié correspond exactement à ce que l'api accepte. Codes d'erreur : `weather_not_configured`, `weather_unauthorized`, `weather_city_not_found`, `weather_rate_limited`, `weather_unavailable`, `weather_unreachable`, `weather_bad_response`. |

Compte : S = 6 dont 5 en OAuth2, A = 8, R = 6, soit A + R = 14 ≥ 2 × 4 + 2.

**Réserve sur `get_weather`** : le sujet définit une REAction comme une tâche effectuée *dans* le service, et lire la
météo n'en est pas vraiment une. Il faut la montrer dans un vrai cas d'usage (« chaque matin, événement de
l'agenda → météo → mail avec la température ») pour qu'elle ne paraisse pas ajoutée pour le compte.

## 8. À revoir après le MVP

- **Durée de purge (30 jours)** : à réduire ou à allonger selon la taille de `trigger_events` et le plus long délai de renvoi observé.
- **Seuils de 10 s et 10 min** : à confirmer avec les temps de réponse réels des services.
- **Intervalle de poll** : à fixer par action avec #104. Pour Météo, 30 minutes suffisent (au plus un déclenchement par jour) et restent loin de la limite de l'offre gratuite d'OpenWeather.
- **Données de tiers dans l'historique** (Discord) : chaque message lu par `new_message` (texte, auteur) est copié dans `jobs.payload` puis dans `run_steps`, et seuls les `trigger_events` sont purgés. Ces messages viennent de membres du serveur qui n'ont pas consenti à AREA : fixer une durée de conservation des payloads et des étapes, et le dire dans la politique de confidentialité.
- **Connexion Discord perdue** : pas de refresh qui échoue pour Discord. Un salon devenu inaccessible (403, 404) ou un utilisateur qui a quitté le serveur doit désactiver le workflow, comme une connexion révoquée.
- **Baseline des déclencheurs d'état** (Météo) : le premier poll ne déclenche rien, mais le suivant déclenche si l'état est déjà vrai (pluie prévue demain au moment de l'activation). C'est voulu : il n'y a pas d'historique à ne pas rejouer.

## 9. Décisions d'architecture

Les raisons de ce modèle, et ce qu'il a remplacé, sont dans [ADR-0001](adr/0001-workflow-jsonb-et-runs-file.md) et
[ADR-0002](adr/0002-moteur-noeuds-et-file-jobs.md). [benchmark.md](benchmark.md) et
[selection-persistence.md](selection-persistence.md) pointent vers eux.
