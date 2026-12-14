# Architecture d'AREA

> **Nom de notre architecture : un monolithe modulaire, avec un worker en arrière-plan.**

- **Monolithe** : tout le code du serveur est au même endroit, dans un seul projet.
- **Modulaire** : ce code est rangé par sujet (comptes, connexions, workflows, services…).
- **Worker en arrière-plan** : un deuxième programme, tiré du même code, exécute les workflows même quand personne
  n'est connecté.

## Le schéma

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 90, "rankSpacing": 110, "padding": 18, "curve": "basis"}}}%%
flowchart TB
    user(["👤 Utilisateur"])

    subgraph clients ["CLIENTS"]
        web["🖥️ <b>Site web</b><br/>Crée et modifie les workflows<br/><i>React · TypeScript · Vite · React Flow</i><br/><i>servi par nginx</i>"]
        mobile["📱 <b>Application mobile Android</b><br/>Suit et active les workflows<br/><i>Flutter · Dart</i>"]
    end

    subgraph server ["SERVEUR : un seul code, deux programmes (Node.js 22 · TypeScript)"]
        api["🚪 <b>API REST</b><br/>Comptes, connexions, workflows<br/>Reçoit les webhooks<br/><i>Fastify · OpenAPI · Ajv · Drizzle</i>"]
        db[("🗄️ <b>Base de données</b><br/>Comptes, workflows,<br/>file de tâches, historique<br/><i>PostgreSQL 17</i>")]
        worker["⚙️ <b>Worker</b><br/>Surveille les services (polling)<br/>Exécute les workflows<br/><i>Node.js · Zod · Drizzle</i>"]
    end

    google["🔑 <b>Google</b><br/>Se connecter à AREA"]

    subgraph external ["SERVICES DES WORKFLOWS"]
        github["🐙 <b>GitHub</b><br/><i>API REST + webhooks</i>"]
        discord["💬 <b>Discord</b><br/><i>API REST + bot</i>"]
        weather["🌦️ <b>Météo</b><br/><i>API OpenWeather</i>"]
    end

    user --> web
    user --> mobile
    web -->|"HTTP / JSON<br/>cookie de session"| api
    mobile -->|"HTTP / JSON<br/>jeton Bearer"| api
    api <-->|"SQL"| db
    db <-->|"SQL"| worker
    api -->|"OIDC"| google
    api -->|"OAuth2"| external
    external -.->|"webhook (GitHub)"| api
    worker -->|"lit et agit<br/>HTTPS"| external

    classDef person fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef client fill:#dbeafe,stroke:#2563eb,color:#0f172a
    classDef server fill:#dcfce7,stroke:#16a34a,color:#0f172a
    classDef data fill:#fef3c7,stroke:#d97706,color:#0f172a
    classDef ext fill:#f3e8ff,stroke:#9333ea,color:#0f172a
    class user person
    class web,mobile client
    class api,worker server
    class db data
    class google,github,discord,weather ext
```

### Légende

| Sur le schéma | Signification |
|---|---|
| 🟦 Bleu | Ce que l'utilisateur utilise |
| 🟩 Vert | Nos deux programmes côté serveur |
| 🟨 Jaune | Là où tout est enregistré |
| 🟪 Violet | Les services qui ne sont pas à nous |
| *Italique* | Les technologies utilisées |
| Flèche pleine `→` | Le premier contacte le second. Le texte dit comment |
| Flèche double `↔` | Lit et écrit des données |
| Flèche en pointillés `⇢` | Le service nous prévient tout seul (webhook) |

**À retenir :** l'API et le worker ne se parlent jamais directement. Ils passent toujours par la base de données.

## Qui fait quoi ?

| Partie | Son rôle | Ce qu'elle ne fait pas |
|---|---|---|
| 🖥️ **Site web** | Créer un compte, connecter ses services, construire ses workflows, voir l'historique | Il n'exécute aucun workflow |
| 📱 **Application mobile** | Créer un compte, voir ses workflows, les activer ou les désactiver, consulter l'historique | Elle ne construit pas de workflow et ne connecte pas de service |
| 🚪 **API** | Vérifier qui fait la demande, enregistrer les workflows, connecter les services, recevoir les webhooks | Elle n'exécute pas les workflows |
| ⚙️ **Worker** | Surveiller Discord et la météo, vérifier la condition, lancer les réactions, remplir l'historique | Il ne reçoit aucune demande de l'extérieur |
| 🗄️ **Base de données** | Garder les comptes, les workflows, les tâches à faire et l'historique. Les accès aux comptes connectés y sont chiffrés | Elle ne contacte personne |

## Les technologies, partie par partie

### 🖥️ Site web

| Techno | À quoi elle sert |
|---|---|
| **React 19** + **TypeScript** | Construire les pages ; TypeScript repère les erreurs de type avant l'exécution |
| **Vite** | Lancer le site en développement et le préparer pour la production |
| **React Flow** | Dessiner l'éditeur de workflows (les blocs et leurs liens) |
| **TanStack Query** | Charger les données de l'API et les garder à jour |
| **React Router** | Passer d'une page à l'autre |
| **React Aria** | Des boutons et formulaires utilisables au clavier et au lecteur d'écran |
| **i18next** | Traduire le site (français et anglais) |
| **nginx** | Servir le site, et transmettre les demandes `/api` à l'API |

### 📱 Application mobile

| Techno | À quoi elle sert |
|---|---|
| **Flutter** + **Dart** | Construire l'application Android |
| **flutter_secure_storage** | Garder le jeton de session dans le coffre-fort d'Android (Keystore) |
| **flutter_web_auth_2** | Ouvrir la page de connexion Google, puis revenir dans l'application |

### 🚪 ⚙️ Serveur (API et worker)

| Techno | À quoi elle sert |
|---|---|
| **Node.js 22** + **TypeScript** | Exécuter le code du serveur |
| **Fastify 5** | Recevoir les requêtes HTTP et y répondre (API) |
| **OpenAPI** | Le contrat : la liste des routes et de leurs données, partagée avec le web et le mobile |
| **Ajv** | Refuser une requête qui ne respecte pas le contrat |
| **Zod** | Vérifier les réglages de chaque étape d'un workflow et les réponses des services |
| **Drizzle** | Un ORM : lire et écrire dans la base en TypeScript, et gérer les migrations |
| **argon2id** | Hacher les mots de passe |
| **AES-256-GCM** | Chiffrer en base les accès aux comptes connectés |
| **Nodemailer** | Envoyer les mails de confirmation (reçus par **Mailpit** en local) |

### 🗄️ Base de données

**PostgreSQL 17** enregistre tout. Elle sert aussi de **file de tâches** entre l'API et le worker : avec
`FOR UPDATE SKIP LOCKED`, une tâche n'est prise que par un seul worker à la fois. Pas besoin d'un outil en plus, comme
Redis.

### 🔐 Connexions et sécurité

| Terme | Ce que c'est | Où on l'utilise |
|---|---|---|
| **OIDC** (OpenID Connect) | Prouve **qui** est l'utilisateur | « Se connecter avec Google » |
| **OAuth2** | Donne à AREA **le droit d'agir** sur un compte, sans son mot de passe | Connecter GitHub et Discord |
| **PKCE** et **`state`** | Empêchent de détourner une connexion en cours | Avec OIDC et OAuth2 |
| **Session** | Un jeton aléatoire, dont seule l'empreinte est en base | Cookie `HttpOnly` sur le web, en-tête `Bearer` sur le mobile |
| **Webhook signé** | La signature (HMAC-SHA256) prouve que l'envoi vient bien de GitHub | Déclencheurs GitHub |

### 🧰 Outils du projet

| Techno | À quoi elle sert |
|---|---|
| **Docker Compose** | Lancer tout le projet avec une seule commande |
| **Vitest**, **flutter test** | Lancer les tests automatiques |
| **GitHub Actions** | La CI : tout vérifier à chaque envoi de code |

## Un exemple : « un bug est signalé sur Discord »

Le workflow : si un message contient « bug », créer une issue GitHub, puis répondre sur Discord.

```mermaid
sequenceDiagram
    autonumber
    actor U as 👤 Utilisateur
    participant D as 💬 Discord
    participant W as ⚙️ Worker
    participant B as 🗄️ Base
    participant G as 🐙 GitHub

    U->>D: Écrit « j'ai un bug »
    W->>D: Y a-t-il un nouveau message ?
    D-->>W: Oui, « j'ai un bug »
    W->>B: Ajoute une tâche à faire
    W->>B: Prend la tâche
    Note over W: Le message contient « bug » ?
    alt Oui
        W->>G: Crée une issue
        W->>D: Répond dans le salon
    else Non
        Note over W: Suit l'autre branche, si elle existe
    end
    W->>B: Enregistre le résultat dans l'historique
```

### Comment AREA sait qu'il s'est passé quelque chose

| Méthode | Comment ça marche | Utilisée pour | Qui s'en occupe |
|---|---|---|---|
| **Polling** | On demande régulièrement « du nouveau ? » | Discord (toutes les 15 s), météo (toutes les 30 min) | Le worker |
| **Webhook** | Le service nous prévient tout de suite | GitHub | L'API, qui laisse une tâche au worker |

Dans les deux cas, la suite est la même : une tâche est ajoutée dans la base, et le worker l'exécute. Un même événement
n'est enregistré qu'une seule fois (contrainte `UNIQUE` dans la base), donc il ne lance pas deux fois le workflow.

## Pourquoi cette architecture ?

| Option | Avantage | Inconvénient pour nous | Choix |
|---|---|---|---|
| **Monolithe simple** : un seul programme | Le plus simple à lancer | Un workflow lent ou un plantage toucherait aussi le site | ❌ |
| **Monolithe modulaire + worker** : un seul code, deux programmes | Le site répond même si un workflow est lent, et le code reste partagé | Les deux programmes dépendent de la même base | ✅ |
| **Microservices** : un programme par sujet | Chaque partie évolue séparément | Beaucoup plus de choses à déployer, relier et surveiller, pour une équipe de 4 | ❌ |

### Et si une partie tombe en panne ?

| En panne | Ce qui se passe |
|---|---|
| **Worker** | Le site et l'application marchent toujours. Les tâches attendent dans la base et sont exécutées à son retour. |
| **API** | Le site et l'application ne peuvent plus rien charger, et les webhooks envoyés pendant la panne ne sont pas reçus. Les workflows Discord et météo continuent. |
| **Base de données** | Tout s'arrête : c'est le point faible de cette architecture. |
| **Un service externe** | Seuls les workflows qui l'utilisent échouent. L'erreur est visible dans l'historique. |

## Petit lexique

| Mot | Explication |
|---|---|
| **API** | La porte d'entrée du serveur : le site et l'application lui envoient leurs demandes. |
| **Workflow** | Un déclencheur, une condition si besoin, puis une ou plusieurs réactions. |
| **Déclencheur** | Ce qui lance le workflow, par exemple un nouveau message. |
| **Réaction** | Ce qu'AREA fait ensuite, par exemple créer une issue. |
| **Issue** | Un ticket sur GitHub, par exemple pour signaler un bug. |

## Pour aller plus loin

- Deux programmes, un seul code : [ADR-0005](adr/0005-deux-processus-une-image.md)
- Le moteur de workflows et la liste des tâches : [ADR-0002](adr/0002-moteur-noeuds-et-file-jobs.md)
- Les webhooks : [ADR-0003](adr/0003-webhooks-recus-par-api.md)
- Le chiffrement des accès : [ADR-0012](adr/0012-chiffrement-des-jetons.md)
- La base de données en détail : [schema-db.md](schema-db.md)
