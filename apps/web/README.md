# AREA - client web

Client web d'AREA : connexion, gestion des services, builder de workflows et paramètres du compte.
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
| Éditeur visuel du builder | React Flow (`@xyflow/react`) |
| Styles | CSS Modules et tokens CSS (thème clair et sombre) |
| Types de l'API | openapi-typescript, depuis `openapi.yaml` |
| Tests | Vitest, Testing Library, MSW (faux serveur des tests), axe-core, Playwright |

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
| `npm run a11y:axe` | Audit axe-core de tous les écrans (serveur et front lancés), résultat dans [scripts/a11y/results/axe.md](scripts/a11y/results/axe.md) |
| `npm run a11y:keyboard` | Parcours au clavier seul, dont la création d'une AREA complète, résultat dans [scripts/a11y/results/keyboard.md](scripts/a11y/results/keyboard.md) |

## Organisation

```
src/
  app/            point d'entrée, routes (paths.ts, routes.tsx), menu, accès connecté, pages 404 et erreur
  features/
    auth/         connexion, inscription, confirmation de l'email, paramètres, suppression du compte
    builder/      éditeur de workflows (model/ testé sans interface, components/, api/)
    legal/        mentions légales, confidentialité, conditions d'utilisation
    services/     connexion et déconnexion des services
    workflows/    liste « Mes AREA », activation, statistiques, historique, export et import (modèles)
  mocks/          fausse API de développement (MSW), à supprimer quand le back est prêt
    workflows/    liste « Mes AREA », activation, statistiques, historique des exécutions
  shared/
    api/          client HTTP (URL de base, délai max, erreurs), types générés et messages d'erreur traduits
    catalog/      catalogue des services (/about.json), connexions, logos
    i18n/         configuration i18next et traductions (locales/fr.json, locales/en.json)
    layouts/      mises en page communes
    lib/          petits hooks partagés (usePageTitle)
    styles/       tokens.css (couleurs, tailles, espacements, thème sombre) et reset.css
    theme/        choix du thème (système, clair, sombre)
    ui/           composants génériques basés sur React Aria (Button, TextField...)
  test/           configuration des tests (MSW, rendu d'une route) et données fixes (fixtures.ts)
```

Une feature ne va pas chercher les fichiers internes d'une autre feature. Ce qui est partagé va dans `shared/`.

L'adresse de l'API vient de `VITE_API_URL` (par défaut `/api`). En développement, Vite transmet `/api/...` au
serveur sur `localhost:8080` en retirant `/api` (`API_PROXY_TARGET` pour changer l'adresse). En production,
nginx fait la même chose vers le conteneur `api`.

Les types des requêtes et réponses sont générés depuis le contrat dans `src/shared/api/schema.d.ts` : ne pas
les écrire à la main, relancer `npm run gen:api` quand `openapi.yaml` change (la CI vérifie qu'ils sont à jour).

### Lancer le back pour le développement

Tous les écrans passent par le vrai serveur. Une seule fois, créer la clé qui chiffre les jetons des services
(le serveur refuse de démarrer sans elle), puis lancer le serveur, depuis la racine du dépôt :

```bash
echo "TOKEN_ENCRYPTION_KEY=k1:$(openssl rand -base64 32)" >> apps/server/.env
WEB_URL=http://localhost:5173 docker compose up --build postgres migrate mailpit api worker
```

`WEB_URL` indique au serveur l'adresse du front : c'est la seule origine acceptée avec le cookie de session,
et l'adresse des liens envoyés par mail. Les mails de confirmation arrivent dans Mailpit, sur
http://localhost:8025.

La connexion Google et la connexion des services ont besoin de leurs identifiants OAuth dans `apps/server/.env`
(voir `.env.example` à la racine). Sans eux, le serveur répond 404 et le front l'explique.

Les statistiques sur 7 jours et la dernière exécution de chaque AREA sont calculées par le front à partir de
l'historique (`GET /workflows/{id}/runs`) : le contrat n'a pas de route de statistiques.

## Avec Docker

Depuis la racine du dépôt : `docker compose up --build`. Le site est sur http://localhost:8081, l'API sur
http://localhost:8080.

## Documentation

- [doc/builder-web.md](../../doc/builder-web.md) : le builder, pourquoi un canvas, clavier et lecteur d'écran, mapping `{{ … }}`.
- [doc/accessibility.md](../../doc/accessibility.md) : audit WCAG 2.2 AA du client web, avec les derniers résultats
  dans [scripts/a11y/results/](scripts/a11y/results/).
- [doc/selection-front-end.md](../../doc/selection-front-end.md) : choix de la stack.
- [doc/rgpd-front.md](../../doc/rgpd-front.md) : RGPD côté front.
- [doc/templates.md](../../doc/templates.md) : format des modèles d'AREA, vérifications à l'import, versions.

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

Le front suit le contrat `apps/server/openapi.yaml` (version 0.10.0) et utilise directement toutes les routes
destinées au web : authentification (locale et Google, avec la limite d'essais), `/me` et la suppression du compte,
catalogue, connexion des services, workflows (dont activer et désactiver) et historique des exécutions. Il n'y a
plus de fausse API : MSW ne sert qu'au faux serveur des tests. Seul le renvoi du mail de confirmation
(`POST /auth/resend-verification`, #126) n'est pas encore relié.

- Connexion par email et mot de passe (`POST /auth/login`) : le serveur pose un cookie `area_session`
  (HttpOnly), le front ne voit jamais le jeton. L'utilisateur connecté est lu avec `GET /me`.
- Inscription avec acceptation des conditions (`accepted_terms`), confirmation de l'email sur `/verify-email`.
  Si le lien a expiré ou si le mail est perdu, un bouton renvoie un nouveau lien (`POST /auth/resend-verification`)
  depuis la connexion, la page du lien et la fin de l'inscription.
- Connexion Google : `/auth/oidc/google/authorize?client=web`, puis retour sur `/auth/callback`, qui explique
  chaque erreur du serveur (`access_denied`, `email_taken`, `provider_unreachable`…).
- Mes AREA (`/workflows`) : liste, activation (un refus du serveur, comme un service à connecter, est affiché
  au-dessus de la liste), dernière exécution, statistiques sur 7 jours, services révoqués, déclencheur en échec (`trigger_error`, traduit
  avec sa raison et la date du dernier essai). Historique
  (`/workflows/:id/runs`) : exécutions de la plus récente à la plus ancienne, par pages de 20, avec le détail
  de chaque étape (valeurs envoyées, résultat, erreur). Services (`/services`) : connexion par OAuth2 et
  déconnexion ; au retour du service, la page confirme la connexion ou explique l'échec. Paramètres (`/settings`) en trois onglets : compte, apparence (langue, thème clair / sombre),
  confidentialité (documents légaux, suppression du compte).
- Builder (`/workflows/new`, `/workflows/:id/edit`) : éditeur visuel en nœuds (React Flow), avec la liste de
  tous les services du catalogue et leurs logos pour ajouter une étape. Déclencheur, réactions, une condition avec branches OUI /
  NON, sans maximum de réactions. Les paramètres de chaque étape sont générés depuis le JSON Schema du
  catalogue, et seules les valeurs des étapes précédentes sont proposées (`{{ trigger.title }}`…). Les erreurs
  sont vérifiées avant l'envoi, puis celles du serveur (422) sont rattachées à la bonne étape. Tout se fait au
  clavier : boutons pour déplacer ou supprimer une étape, annonces pour les lecteurs d'écran. L'AREA peut être
  supprimée depuis l'en-tête du builder. Le modèle est dans
  `src/features/builder/model/`, testé sans interface.
- Modèles (ENG-TEMPLATES) : « Exporter » sur chaque AREA télécharge un fichier versionné sans identifiant ;
  « Importer une AREA » (`/workflows/import`) vérifie le fichier (format, version, structure, empreinte),
  nomme les services à connecter et ne crée rien tant qu'il en manque. Format et règles dans
  [doc/templates.md](../../doc/templates.md).
