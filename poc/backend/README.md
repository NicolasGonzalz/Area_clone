# PoC back-end : Fastify vs FastAPI vs Go + chi

Code exploratoire qui appuie le document de sélection back-end. Chaque candidat implémente **le même contrat**
([openapi.yaml](openapi.yaml)) avec **sa façon idiomatique de valider**, sans réglage particulier : on mesure
le comportement par défaut, celui qu'on obtient si personne n'y pense.

| Candidat | Version | Validation des entrées |
|---|---|---|
| [fastify/](fastify/src/server.ts) | Node 22, Fastify 5.12, TypeScript 5.9 | Schémas lus directement depuis `openapi.yaml` (Ajv) |
| [fastapi/](fastapi/app/main.py) | Python 3.13, FastAPI 0.165, Pydantic 2.14 | Modèles Pydantic écrits à la main |
| [go-chi/](go-chi/main.go) | Go 1.26, chi 5.5, kin-openapi 0.153 | Requête validée contre `openapi.yaml` (kin-openapi) |

Endpoints : `POST /workflows` (valide puis enregistre en JSONB dans Postgres), `GET /workflows/{id}`,
`GET /fanout?n=` (n appels HTTP sortants simultanés vers un faux service qui répond en 200 ms, pour imiter
le worker qui poll Gmail, GitHub…), `GET /health`.

## Relancer

Seul Docker est nécessaire.

```sh
cd poc/backend
docker compose up -d --build   # postgres + mock-slow + les 3 serveurs (3001, 3002, 3003) + fastify-hardened (3004)
./bench/attacks.sh             # question 1  -> bench/results/attacks.md
./bench/measure.sh             # questions 2, 4, 5 -> bench/results/measure.md (~4 min)
docker compose down -v
```

## Résultats (29/11/2026, 16 cœurs, 15 Go, Docker 29.9)

### 1. Sécurité : les entrées invalides sont-elles rejetées par défaut ?

Le contrat exige **400** et aucune écriture en base.

| Cas | fastify | fastapi | go-chi |
|---|---|---|---|
| 1. champ requis manquant (steps) | 400 | 422 | 400 |
| 2. mauvais type (`name: 123`) | **201**, `123` converti en `"123"` | 422 | 400 |
| 3. champ en trop (`is_admin`) | **201**, champ supprimé sans erreur | **201**, champ ignoré | 400 |
| 4. clé `__proto__` | 400 | **201**, clé ignorée | 400 |
| 5. liste `steps` vide | 400 | 422 | 400 |
| 6. JSON malformé | 400 | 422 | 400 |
| 7. corps de 50 Mo | **413 en 5 ms** | 422 en 0,86 s | 400 en 2,5 s |

Vérification sur Fastify durci (`fastify-hardened`) : **400 sur les cas 1 à 6, 413 sur le cas 7**, aucune ligne créée
([bench/results/attacks.md](bench/results/attacks.md)).

Aucun cas 201 n'a écrit le champ malveillant en base : on l'a vérifié en lisant les lignes créées
(`is_admin` et `__proto__` absents, `name` enregistré `"123"`). Le problème est ailleurs : **la requête est
acceptée alors que le contrat dit qu'elle est invalide**, et l'appelant n'en sait rien.

Ce qu'on en tire :
- **go-chi** est le seul à appliquer le contrat à la lettre, mais il lit le corps de 50 Mo en entier avant de le rejeter. Aucune limite de taille par défaut.
- **fastify** coupe les gros corps immédiatement (limite de 1 Mo par défaut) et bloque `__proto__` (risque réel en JavaScript : pollution de prototype). En revanche sa configuration Ajv par défaut (`coerceTypes`, `removeAdditional`) **corrige en silence** au lieu de rejeter.
- **fastapi** ignore les champs inconnus, répond 422 au lieu de 400 et lit lui aussi le gros corps en entier.

### 2. Sécurité : failles connues dans les images (Trivy 0.76.2)

| | fastify | fastapi | go-chi |
|---|---|---|---|
| Paquets dans l'image | 284 | 130 | 31 |
| CVE HIGH / CRITICAL | 10 / 0 | 59 / 0 | 2 / 0 |
| … dont dans nos dépendances | **0** | **0** | **0** |
| Origine | npm livré avec `node:22-alpine` | paquets système Debian (`python:3.13-slim`) + pip de l'image | OpenSSL d'Alpine 3.22 |

Le nombre de CVE dépend de **l'image de base**, pas du framework. Une image finale sans npm (ou distroless)
ferait tomber Fastify à 0, et une base Alpine réduirait FastAPI.

### 3. Le serveur suit-il le contrat écrit avant le code ?

- **fastify** et **go-chi** valident **directement depuis `openapi.yaml`**. Une modification du contrat s'applique sans toucher au code de validation.
- **fastapi** a une **deuxième source de vérité** (les modèles Pydantic), et les écarts sont visibles dès ce PoC : 422 au lieu de 400, erreur 404 au format `{"detail"}` au lieu de `{"error"}`.

### 4 et 5. Appels sortants simultanés et coût

| Mesure | fastify | fastapi | go-chi |
|---|---|---|---|
| Lignes de code | 55 | 58 | 166 |
| Build sans cache (s) | 21,9 | 21,4 | 35,2 |
| Taille de l'image (Mo) | 256 | 266 | 32 |
| Démarrage à froid jusqu'au 1er `/health` (ms) | 1 192 | 1 668 | 425 |
| RAM au repos | 30 Mo | 41 Mo | 7 Mo |
| Fan-out 500 appels, 3 essais à froid (ms) | 832 / 868 / 799 | **échec HTTP 500** (5,4 à 9 s) | 298 / 273 / 286 |
| RAM après fan-out | 60 Mo | 51 Mo | 30 Mo |

Diagnostic de l'échec FastAPI (hypothèse, puis preuve) : httpx limite le pool à 100 connexions, et une
requête qui attend une connexion libre plus de 5 s lève `httpx.PoolTimeout` (vu dans les logs). Mesure en
faisant varier n, sur un conteneur redémarré :

| n | 50 | 100 | 150 | 200 | 300 | 500 |
|---|---|---|---|---|---|---|
| durée FastAPI (s) | 0,40 | 0,53 | 1,11 | 1,84 | 4,69 | échec |

Ça tient jusqu'à 100 puis ça se dégrade bien plus vite que les vagues de 200 ms ne l'expliquent. C'est un
réglage par défaut, mais c'est exactement la charge du worker AREA.

## Fiche de preuve sécurité (format `sujet/area-security_evidence.pdf`)

- **Scénario.** Un client authentifié (ou un attaquant avec un compte) envoie un workflow volontairement invalide à `POST /workflows` : types faux, champs non prévus (`is_admin`), `__proto__`, corps géant. Cible : la base des workflows et la mémoire du serveur. Sans protection : données hors contrat acceptées, pollution de prototype en JS, épuisement mémoire.
- **Reproduction.** `./bench/attacks.sh` (aucune donnée réelle, aucun identifiant).
- **Preuve observée.** Tableau de la question 1 : code HTTP et nombre de lignes en base avant et après chaque requête, dans [bench/results/attacks.md](bench/results/attacks.md).
- **Protection.** Validation contre le contrat avant le handler (Ajv pour Fastify, kin-openapi pour Go, Pydantic pour FastAPI), limite de taille du corps native chez Fastify, `secure-json-parse` de Fastify pour `__proto__`.
- **Vérification (candidat retenu : Fastify).** Le service `fastify-hardened` (même image, `VALIDATION_MODE=hardened`, port 3004) est attaqué par le même `attacks.sh` : **400 sur les 6 cas, 413 en 3 ms sur le corps de 50 Mo, aucune ligne créée**. Contrôle inverse : une requête valide donne toujours 201, `GET /workflows/{id}` 200, `?n=10` 200, et `?n=abc` comme un id non-UUID donnent 400.
- **Limites.** Ces tests ne couvrent que la validation de forme du corps. Ils ne couvrent pas l'authentification, les droits d'accès, les références `{{ … }}` entre nœuds ni le contenu des paramètres des services.

## Corrections

**Fastify (appliquée et vérifiée, [fastify/src/server.ts](fastify/src/server.ts), `hardenedValidator`).** Un compilateur Ajv par partie de la requête :
- **corps JSON** : `coerceTypes: false`, `removeAdditional: false`. Un mauvais type ou un champ en trop donne 400 ;
- **paramètres d'URL** (query, path) : conversion de type gardée, parce qu'ils arrivent toujours en texte.

La première version désactivait la conversion partout, via l'option globale `ajv.customOptions`. Le contrôle inverse l'a fait échouer : `GET /fanout?n=10` répondait 400 (« querystring/n must be integer »). D'où la séparation corps / URL.

Les autres candidats (identifiées, non appliquées puisqu'ils ne sont pas retenus) :

| Candidat | Défaut observé | Correction |
|---|---|---|
| fastapi | champs ignorés, 422, pas de limite de corps, pool httpx | `model_config = ConfigDict(extra="forbid", strict=True)`, handler 422 vers 400, middleware de taille, `httpx.Limits(max_connections=None)` |
| go-chi | corps lu sans limite | `http.MaxBytesReader` dans le middleware |

## Décision (30/11/2026)

**Fastify retenu**, avec la validation durcie ci-dessus. Il est le plus compact, valide directement depuis le
contrat, coupe nativement les gros corps et bloque `__proto__`, et partage TypeScript avec le client web. Son défaut
mesuré (Ajv qui corrige en silence) se règle en quelques lignes, et la correction est vérifiée.

## Lecture avant décision

- **go-chi** gagne sur les chiffres bruts (image, RAM, démarrage, fan-out) et sur la stricte application du contrat, mais demande 3 fois plus de code pour la même chose.
- **fastify** est le plus compact, valide depuis le contrat et a les meilleures protections natives (taille, `__proto__`). Il faut durcir la configuration d'Ajv. C'est le seul qui partage son langage (TypeScript) avec le client web.
- **fastapi** cumule le plus d'écarts au contrat et l'échec du fan-out par défaut.

Le choix final est à trancher dans le document de sélection, en tenant compte des compétences du groupe.
