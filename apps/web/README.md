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

L'adresse de l'API vient de `VITE_API_URL` (par défaut `/api/v1`, derrière le même domaine).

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

Le serveur n'existe pas encore : l'interface est préparée en attendant l'API.

- Page de connexion : faite, en français et en anglais. Le formulaire appelle `POST /auth/login` et gère
  les identifiants faux (401), le trop de tentatives (429 avec `Retry-After`) et le serveur injoignable.
  Google et GitHub redirigent vers `/auth/google` et `/auth/github` du serveur.
- Page d'inscription : faite. Le formulaire appelle `POST /auth/register`, vérifie la longueur (12 caractères,
  à aligner sur la règle du serveur) et la confirmation du mot de passe, puis annonce l'email de confirmation.
- Routes : `/` redirige vers `/login`, toute autre URL affiche la page 404.
- Tests : connexion, inscription, langues, routes et accessibilité (axe), dans `features/auth/pages/*.test.tsx`.
- Les routes de l'API sont provisoires : à aligner sur `openapi.yaml` dès qu'il existe.
- Builder, services, historique : à venir.
