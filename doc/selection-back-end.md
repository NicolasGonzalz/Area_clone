# Document de sélection back-end

Ce document couvre le serveur d'application : le processus `api` (HTTP, auth, OAuth2, webhooks, OpenAPI) et le
processus `worker` (polling des hooks, dédup, moteur de workflow), issus de la même image.

## Besoin

Ce que le sujet et notre architecture demandent au back-end :

- **valider toute entrée** contre le contrat `openapi.yaml`, écrit avant le code et partagé entre les membres ;
- tenir une charge faite surtout d'**appels HTTP sortants simultanés** : le worker poll Gmail, GitHub, Discord… pour tous les workflows actifs ;
- tourner dans **Docker Compose**, avec une image raisonnable et un démarrage rapide ;
- être maintenable par une équipe de 4 qui code aussi le client web.

## Candidats

| Candidat | Versions testées | Validation des entrées |
|---|---|---|
| Node.js + TypeScript + Fastify | Node 22, Fastify 5.12 | Schémas lus directement depuis `openapi.yaml` (Ajv) |
| Python + FastAPI | Python 3.13, FastAPI 0.165, Pydantic 2.14 | Modèles Pydantic écrits à la main |
| Go + chi | Go 1.26, chi 5.5, kin-openapi 0.153 | Requête validée contre `openapi.yaml` (kin-openapi) |

Écartés sans être codés :
- **NestJS** : il ajoute DI et décorateurs par-dessus Express ou Fastify, sans besoin identifié pour un monolithe de cette taille.
- **Kotlin + Spring Boot** : framework et JVM les plus lourds des candidats, sans avantage pour une charge d'appels sortants.

## Preuve pratique

PoC dans [poc/backend/](../poc/backend/). Le même mini-serveur dans les trois technos, avec le même contrat :
- `POST /workflows` : valide puis enregistre en JSONB dans Postgres ;
- `GET /workflows/{id}` : relit le workflow ;
- `GET /fanout?n=` : n appels sortants simultanés vers un faux service qui répond en 200 ms.

Chaque candidat est mesuré **avec ses réglages par défaut**, ceux qu'on obtient si personne n'y pense.

Relance (seul Docker est nécessaire) :
```sh
cd poc/backend && docker compose up -d --build && ./bench/attacks.sh && ./bench/measure.sh
```

Mesuré le 29/11/2026, vérification refaite le 30/11/2026 :

| Critère | Fastify | FastAPI | Go + chi |
|---|---|---|---|
| **Sécurité : entrées invalides rejetées par défaut** (contrat : 400, rien en base) | 5 / 7 : un mauvais type est converti, un champ en trop est supprimé sans erreur | 4 / 7, et répond 422 au lieu de 400 ; champ en trop et `__proto__` acceptés | 7 / 7 |
| **Sécurité : corps de 50 Mo** | coupé en 4 ms (413, limite native de 1 Mo) | lu en entier, rejeté en 0,9 s | lu en entier, rejeté en 1,9 s |
| **Sécurité : clé `__proto__`** (pollution de prototype) | rejetée nativement | acceptée, puis ignorée | rejetée |
| **Sécurité : CVE HIGH/CRITICAL dans nos dépendances** (Trivy) | 0 | 0 | 0 |
| CVE HIGH/CRITICAL dans toute l'image (image de base comprise) | 10 (npm de `node:22-alpine`) | 59 (Debian de `python:3.13-slim`) | 2 (OpenSSL d'Alpine) |
| Validation tirée directement du contrat | oui | non, deuxième source de vérité | oui |
| 500 appels sortants simultanés | 0,8 s | **échec** (`httpx.PoolTimeout`) | 0,3 s |
| Lignes de code | 55 | 58 | 166 |
| Image / RAM au repos | 256 Mo / 30 Mo | 266 Mo / 41 Mo | 32 Mo / 7 Mo |

L'échec de FastAPI a été diagnostiqué en faisant varier le nombre d'appels. Le pool httpx par défaut (100 connexions,
5 s d'attente maximum) tient jusqu'à 100 appels, puis se dégrade : 1,8 s à 200, 4,7 s à 300, échec à 500.

## Choix

**Node.js 22 + TypeScript + Fastify**, avec une validation durcie.

- **Le plus compact** (55 lignes), et il **valide directement depuis `openapi.yaml`** : changer le contrat change la validation, sans code à réécrire.
- **Les meilleures protections natives** : il coupe les gros corps avant de les lire et rejette `__proto__`.
- **Même langage que le client web** (TypeScript) : les types générés depuis le contrat servent aux deux.
- 0,8 s pour 500 appels sortants simultanés, largement suffisant à l'échelle d'AREA.

**Défaut mesuré, corrigé et vérifié.** Par défaut, Ajv convertit les types et supprime les champs en trop sans
erreur. La correction ([server.ts](../poc/backend/fastify/src/server.ts), `hardenedValidator`) :
- **corps JSON** : aucune conversion de type, aucune suppression silencieuse ;
- **paramètres d'URL** : conversion gardée, parce qu'ils arrivent toujours sous forme de texte.

Après correction, `attacks.sh` donne 400 sur les 6 cas et 413 sur le corps de 50 Mo, sans rien écrire en base.
Les requêtes valides passent toujours. Une première version qui coupait la conversion partout cassait
`GET /fanout?n=10` : c'est le contrôle inverse qui l'a révélé.

Ce qu'on accepte en échange :
- une image et une RAM 8 fois plus grandes qu'en Go, et un démarrage plus lent (1,2 s contre 0,4 s) ;
- **la configuration de validation à durcir et à garder testée** : `attacks.sh` devient un test de non-régression en CI.

## Ce qui changerait le choix

| Si | Alors |
|---|---|
| L'équipe est plus à l'aise en Go | Go + chi : meilleurs chiffres bruts et contrat appliqué à la lettre, au prix de 3 fois plus de code et de types non partagés avec le web |
| Le nombre de workflows actifs exigeait des milliers de polls simultanés | Remesurer le fan-out à cette échelle ; Go garde la marge la plus grande |
| L'équipe préfère Python | FastAPI, avec `extra="forbid"`, une limite de taille de corps et un pool httpx configuré |
