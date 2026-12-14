# AREA

**AREA** automatise des tâches entre services, à la manière d'IFTTT ou de Zapier. Un utilisateur construit un
workflow : **un déclencheur** (« Action » : un message arrive sur Discord, de la pluie est prévue demain…), puis des
**réactions** (« REActions » : envoyer un message, créer une issue GitHub…), avec si besoin **une condition** qui
choisit la branche à exécuter.

Le projet comprend trois parties :

- **un serveur** (Node.js, Fastify, PostgreSQL) qui expose l'API REST et exécute les workflows en arrière-plan ;
- **un client web** (React) pour créer les workflows dans un éditeur visuel ;
- **une application mobile** Android (Flutter) pour suivre et piloter ses workflows.

Projet de 3e année Epitech, groupe de 4.

---

## Aperçu

### Web

| Éditeur de workflow : déclencheur, condition, deux branches | Mes AREA |
|---|---|
| ![Éditeur de workflow](doc/screenshots/web-builder.png) | ![Liste des workflows](doc/screenshots/web-workflows.png) |

| Connexion | Services |
|---|---|
| ![Connexion](doc/screenshots/web-login.png) | ![Services](doc/screenshots/web-services.png) |

### Mobile

| Mes AREA | Détail d'une exécution | Services | Thème sombre |
|---|---|---|---|
| ![Mes AREA](apps/mobile/docs/screenshots/03-workflows.png) | ![Exécution](apps/mobile/docs/screenshots/05-detail-execution.png) | ![Services](apps/mobile/docs/screenshots/06-services.png) | ![Sombre](apps/mobile/docs/screenshots/09-workflows-sombre.png) |

Toutes les captures du mobile : [apps/mobile/README.md](apps/mobile/README.md#captures).

---

## Démarrer

Prérequis : **Git** et **Docker** avec Docker Compose v2. Rien d'autre à installer.

```bash
git clone https://github.com/NicolasGonzalz/Area_clone.git
cd Area_clone
cp apps/server/.env.example apps/server/.env
echo "TOKEN_ENCRYPTION_KEY=k1:$(openssl rand -base64 32)" >> apps/server/.env
docker compose up --build
```

La clé chiffre les jetons OAuth en base ([ADR-0012](doc/adr/0012-chiffrement-des-jetons.md)) : sans elle, l'API
refuse de démarrer. Le premier build prend 10 à 15 minutes (SDK Android pour l'APK) ; les suivants utilisent le cache.

| Adresse | Contenu |
|---|---|
| http://localhost:8081 | Client web |
| http://localhost:8081/client.apk | Application Android à installer |
| http://localhost:8080 | API REST |
| http://localhost:8080/docs | Documentation interactive de l'API (OpenAPI) |
| http://localhost:8080/about.json | Catalogue des services, Actions et REActions |
| http://localhost:8025 | Mailpit : les mails envoyés en local (confirmation d'inscription) |

Après l'inscription, le lien de confirmation arrive dans Mailpit. Sur l'émulateur Android, l'adresse du serveur
est `http://10.0.2.2:8080` (déjà remplie) ; sur un téléphone, l'adresse IP de l'ordinateur.

### Services externes (facultatif)

Sans clé, tout fonctionne sauf les appels aux services eux-mêmes. Pour les activer, remplir dans
`apps/server/.env` (chaque variable est expliquée dans [.env.example](apps/server/.env.example)) :

| Pour | Variables |
|---|---|
| Météo | `OPENWEATHER_API_KEY` |
| Discord | `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` |
| GitHub | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, et `PUBLIC_API_URL` pour recevoir les webhooks |
| Connexion avec Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |

Le fichier `.env` n'est jamais commité.

---

## Services disponibles

| Service | Connexion | Actions (déclencheurs) | REActions |
|---|---|---|---|
| Météo | aucune (clé du serveur) | Pluie prévue demain · Température au-dessus d'un seuil | Obtenir la météo |
| Discord | OAuth2 (invitation du bot) | Nouveau message dans un salon | Envoyer un message |
| GitHub | OAuth2 | Nouvelle issue · Nouveau push | Créer une issue |

La liste à jour est toujours celle de `GET /about.json`.

---

## Organisation du dépôt

```
apps/
  server/    API et worker (Node.js, TypeScript, Fastify, Drizzle, PostgreSQL)
  web/       client web (React, Vite, React Flow)
  mobile/    application Android (Flutter)
doc/         documentation technique, ADR, planning
poc/         preuves de concept qui ont servi aux choix techniques
compose.yaml toute la stack : postgres, migrate, api, worker, mailpit, web, mobile (build de l'APK)
```

Détails propres à chaque client : [web](apps/web/README.md), [mobile](apps/mobile/README.md).

### Développer sans Docker

Prérequis : Node.js 22, Flutter pour le mobile, et le fichier `apps/server/.env` créé comme dans « Démarrer ». Si toute
la stack tourne déjà dans Docker, l'arrêter d'abord (`docker compose stop`) : l'API utilise le même port.

Depuis la racine du dépôt, une seule fois :

```bash
npm ci --prefix apps/server
npm ci --prefix apps/web
```

Puis, toujours depuis la racine, **un terminal par bloc** :

```bash
# 1. Base et mails, puis l'API
docker compose up -d --wait postgres mailpit
cd apps/server
npm run db:migrate
env WEB_URL=http://localhost:5173 npm run dev:api
```

```bash
# 2. Worker
cd apps/server
npm run dev:worker
```

```bash
# 3. Client web : http://localhost:5173
cd apps/web
npm run dev
```

```bash
# 4. Application mobile (facultatif)
cd apps/mobile
flutter pub get
flutter run
```

`WEB_URL` donne à l'API l'adresse du front : sans elle, les liens des mails pointent vers le port 8081 et la création
d'un workflow est refusée (403 `invalid_origin`).

Contrôles lancés par la CI à chaque push et pull request (`.github/workflows/ci.yml`) :

| | Commandes |
|---|---|
| Serveur | `npm run lint`, `npm run typecheck`, `npm test` (avec une base PostgreSQL de test), `npm run build` |
| Web | `npm run lint`, `npm run typecheck`, `npm run i18n:check`, `npm test`, `npm run build`, `npm audit` ; types de l'API régénérés depuis le contrat |
| Mobile | `dart format`, `flutter analyze`, `flutter test`, `flutter build apk` |

---

## Documentation technique

| Sujet | Document |
|---|---|
| **Architecture : schéma, rôle de chaque partie** | [doc/architecture.md](doc/architecture.md) |
| Contrat de l'API (source de vérité) | [apps/server/openapi.yaml](apps/server/openapi.yaml), servi sur `/docs` |
| Base de données, file de jobs, polling, exécutions | [doc/schema-db.md](doc/schema-db.md) |
| Décisions d'architecture (ADR) | [doc/adr/](doc/adr/README.md) |
| Éditeur de workflow du web | [doc/builder-web.md](doc/builder-web.md) |
| Choix des technologies | [back-end](doc/selection-back-end.md), [front-end](doc/selection-front-end.md), [persistance](doc/selection-persistence.md) |
| Périmètre du produit | [doc/product-scope.md](doc/product-scope.md) |
| Features additionnelles retenues | [doc/selection-features.md](doc/selection-features.md) |
| Accessibilité | [doc/accessibility.md](doc/accessibility.md) |
| Planning et journal des changements | [doc/planning.md](doc/planning.md) |

---

## Équipe

| Membre | Rôle |
|---|---|
| [Marinj91](https://github.com/Marinj91) | Back-end : API, authentification, contrat OpenAPI |
| [DanielLoww](https://github.com/DanielLoww) | Back-end : moteur d'exécution, worker, services |
| [EvansRamin](https://github.com/EvansRamin) | Client web |
| [NicolasGonzalz](https://github.com/NicolasGonzalz) | Application mobile, infrastructure et CI |
