# Synthèse de la stack

Ce document résume les choix techniques du projet. Le détail des comparaisons et des preuves est dans les
documents de sélection listés sous le tableau.

## Stack retenue

Deux langages en tout : TypeScript pour le serveur et le web, Kotlin pour le mobile.

| Couche | Choix | Raison principale | Alternative écartée pour ce projet |
| --- | --- | --- | --- |
| Back-end | Node.js 22 + TypeScript + Fastify | Charge faite surtout d'appels HTTP sortants, validation JSON Schema native, même langage que le web | NestJS : DI et décorateurs sans besoin ici. FastAPI : bon choix si l'équipe préfère Python |
| Contrat | openapi.yaml écrit d'abord, Scalar sur /docs | Le sujet en fait le contrat entre membres : il doit exister avant le code | OpenAPI généré depuis le code (envisagé au départ) : le contrat arrive trop tard pour travailler en parallèle |
| Base | PostgreSQL 17 + Drizzle ORM | UNIQUE pour la dédup, JSONB pour les workflows, SKIP LOCKED pour la file, migrations SQL lisibles | MongoDB (pas de transaction sans replica set, injectable via le driver), MySQL (deadlocks dans la file en isolation par défaut), SQLite (un seul écrivain), Prisma (SQL brut obligatoire pour SKIP LOCKED, image 3 fois plus lourde) |
| File de jobs | Tables Postgres + FOR UPDATE SKIP LOCKED | La table `jobs` est la file, `runs` l'historique, aucun composant en plus ([ADR-0002](adr/0002-moteur-noeuds-et-file-jobs.md), qui remplace « `runs` = file et historique ») | Redis + BullMQ (envisagé au départ) : une seconde source de vérité à synchroniser. pg-boss : reste l'option si ENG-ASYNC revient |
| Validation | zod (paramètres des nodes), JSON Schema du contrat (requêtes HTTP) | Un schéma par node alimente /about.json, le save et les formulaires du builder | Validation écrite à la main |
| Auth | openid-client (OIDC + OAuth2), argon2id, sessions opaques ([ADR-0007](adr/0007-sessions-opaques.md) à [ADR-0011](adr/0011-comptes-locaux.md)) | Bibliothèque certifiée OpenID, un seul outil pour les deux flux | Keycloak auto-hébergé : un service lourd de plus |
| Web | React 19 + Vite + React Aria + react-i18next + TanStack Query + React Router | Écosystème d'accessibilité le plus solide pour WCAG AA | Vue 3, Svelte (à égalité sur XSS et axe dans le PoC ; moins de composants accessibles, argument à confirmer par le PoC du builder accessible, voir [questions-architecture.md](questions-architecture.md)), Next.js (full-stack déconseillé) |
| Mobile | Flutter (Dart), client écrit à la main sur openapi.yaml, flutter_web_auth_2 (login Google, ADR-0013), flutter_secure_storage | Un seul langage à maîtriser pour une équipe qui ne connaît pas Android, hot reload, sécurité via Keystore et AppAuth | Kotlin + Compose (choix initial, remplacé le 09/12 : voir selection-front-end.md), React Native |
| Tests | Vitest, Postgres réel en CI, validation des réponses contre openapi.yaml, Playwright + axe, tests Compose | Couvrent l'unitaire, le fonctionnel, le contrat et l'accessibilité | - |
| Livraison | Docker Compose, GitHub Actions, images sur GHCR | Une CI visible sur chaque PR, déploiement automatique sur main | GitLab CI |
| Gestion de projet | Kanban sur GitHub Projects, sprints d'une semaine, revue de PR obligatoire | Les jalons sont fixés par le sujet, c'est le flux qui compte | Scrum strict, Jira |

Les décisions prises ensuite, en codant, sont dans [adr/](adr/README.md).

Chaque ligne Back-end, Base, Web et Mobile résume un document de sélection, appuyé par un PoC reproductible : [selection-back-end.md](selection-back-end.md), [selection-persistence.md](selection-persistence.md), [selection-front-end.md](selection-front-end.md) (web et mobile).

## Ce qui changerait le choix

| Si | Alors |
| --- | --- |
| L'équipe est plus à l'aise en Kotlin | Back-end en Kotlin + Ktor, modèles partagés avec le mobile |
| L'équipe est plus à l'aise en Python | Back-end en FastAPI, contrat OpenAPI toujours écrit à la main |
| Le PoC du builder accessible montre qu'un canvas est faisable en WCAG AA | Builder en canvas, documenté comme révision |
| L'équipe veut ENG-ASYNC | File sur pg-boss, avec un ADR qui remplace la décision « file en table Postgres » |
