# AREA – client web

Client web d'AREA : connexion, gestion des services, builder de workflows et historique des exécutions.
Il ne contient aucune logique métier et ne parle qu'au serveur, à travers le contrat `openapi.yaml`.

Le choix de la stack est justifié dans [doc/selection-front-end.md](../../doc/selection-front-end.md).

## Stack

| Rôle | Outil |
| --- | --- |
| Interface | React 19, TypeScript |
| Build et serveur de dev | Vite |
| Composants accessibles | React Aria Components |
| Langues (fr, en) | i18next, react-i18next |
| Appels API et cache | TanStack Query |
| Navigation | React Router |
| Styles | CSS Modules et tokens CSS |

## Lancer le projet

Node 20.19 ou plus (version demandée par Vite).

```bash
cd apps/web
npm install
npm run dev       # http://localhost:5173
```

| Commande | Effet |
| --- | --- |
| `npm run dev` | Serveur de développement avec rechargement à chaud |
| `npm run build` | Vérifie les types puis construit dans `dist/` |
| `npm run preview` | Sert le build de `dist/` en local |
| `npm run lint` | ESLint sur tout le projet |
| `npm run typecheck` | Vérifie les types TypeScript |
| `npm run gen:api` | Régénère les types TypeScript depuis `apps/server/openapi.yaml` |
| `npm run i18n:check` | Vérifie que `fr.json` et `en.json` ont exactement les mêmes clés |
| `npm test` | Tests Vitest en mode surveillance (`npm test -- --run` pour un seul passage) |

## Organisation

```
src/
  app/            point d'entrée, routes (paths.ts, routes.tsx), pages 404 et erreur
  features/
    auth/         connexion et inscription (pages/, components/, api/)
  shared/
    api/          client HTTP (URL de base, délai max, erreurs) et messages d'erreur traduits
    i18n/         configuration i18next et traductions (locales/fr.json, locales/en.json)
    layouts/      mises en page communes
    lib/          petits hooks partagés (usePageTitle)
    styles/       tokens.css (couleurs, tailles, espacements) et reset.css
    ui/           composants génériques basés sur React Aria (Button, TextField…)
  test/           configuration des tests (MSW, rendu d'une route)
```

L'adresse de l'API vient de `VITE_API_URL` (par défaut `/api`). En développement, Vite transmet `/api/...` au
serveur sur `localhost:8080` en retirant `/api` (`API_PROXY_TARGET` pour changer l'adresse). En production,
nginx fait la même chose vers le conteneur `api`.

Les types des requêtes et réponses sont générés depuis le contrat dans `src/shared/api/schema.d.ts` : ne pas
les écrire à la main, relancer `npm run gen:api` quand `openapi.yaml` change (la CI vérifie qu'ils sont à jour).

### Connexion simulée (en attendant le back)

Tant que `POST /auth/login` n'existe pas côté serveur, on peut se connecter avec n'importe quel email et mot
de passe en créant `apps/web/.env.development.local` (ignoré par git) :

```
VITE_FAKE_AUTH=true
```

puis en relançant `npm run dev`. Le front crée alors une session factice sans appeler le serveur. Ce mode
n'existe qu'avec `npm run dev` : il est retiré du build de production. Supprimer le fichier pour revenir au
vrai serveur.

## Avec Docker

Depuis la racine du dépôt : `docker compose up --build`. Le site est sur http://localhost:8081, l'API sur
http://localhost:8080.

Une feature ne va pas chercher les fichiers internes d'une autre feature. Ce qui est partagé va dans `shared/`.

## Conventions

- **Textes** : aucun texte visible en dur. Chaque texte a une clé dans `fr.json` **et** `en.json`, utilisée
  avec `t('…')`. `npm run i18n:check` vérifie que les deux fichiers ont les mêmes clés.
- **Styles** : couleurs, tailles de texte, rayons et espacements viennent de `src/shared/styles/tokens.css`.
  Mobile d'abord, avec les points de rupture 640, 1024 et 1440 px.
- **Composants** : un fichier `.tsx` et son `.module.css` du même nom. Dans les features, on utilise les
  composants de `shared/ui`, pas de `<button>` ni d'`<input>` nus.
- **Accessibilité** : WCAG 2.2 AA, exigé par le sujet.
- **Polices** : servies avec le build (`@fontsource`), aucune ressource chargée depuis un domaine tiers.
  Voir [doc/rgpd-front.md](../../doc/rgpd-front.md).

## État actuel

Le front suit le contrat `apps/server/openapi.yaml`. Côté serveur, seules `/health` et `/about.json` existent
pour l'instant : les autres écrans afficheront une erreur tant que leurs routes ne sont pas codées.

- Connexion par email et mot de passe (`POST /auth/login`), avec les erreurs du contrat : identifiants faux,
  email non confirmé, trop de tentatives, champs refusés, serveur injoignable.
- Le jeton de session reste en mémoire et part dans `Authorization: Bearer`. Recharger la page déconnecte
  (choix à confirmer en équipe, SEC-AUTH).
- Inscription (`POST /auth/register`) et confirmation de l'email sur `/verify-email?token=…`.
  La case des conditions est obligatoire, mais n'est pas encore envoyée : le contrat n'a pas de champ pour elle.
- Connexion Google et GitHub : le front demande l'URL au serveur (`/auth/oidc/{provider}/authorize`) puis y
  redirige. Le contrat ne prévoit que `google` pour l'instant : `github` est à ajouter côté back. Le retour
  vers le front reste à définir dans le contrat.
- `/workflows` (connecté uniquement) : liste des workflows et déconnexion.
- Pages légales, 404 et page d'erreur.
- Builder, services, historique : à venir.
