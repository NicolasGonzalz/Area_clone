# PoC front web : React, Vue, Svelte et HTMX

Code exploratoire qui appuie le document de sélection front-end. Chaque candidat affiche **le même écran**
(données en mémoire, sans le back AREA) avec sa bibliothèque i18n idiomatique et sans réglage particulier :

- une liste de workflows, dont un nom piégé `<img src=x onerror="window.__xss=1">` affiché par interpolation normale ;
- un formulaire « ajouter un workflow » (champ avec label, bouton), avec un message d'erreur accessible si le nom est vide (`role="alert"` + `aria-describedby`) ;
- un sélecteur de langue fr/en. Aucune chaîne d'interface dans les composants : les textes sont dans [shared/locales/](shared/locales/), communs aux 3 candidats.

| Candidat | Versions | i18n |
|---|---|---|
| [react/](react/src/App.jsx) | React 19.3, Vite 8.4 | react-i18next 18.0 (i18next 27.2) |
| [vue/](vue/src/App.vue) | Vue 3.5, Vite 8.4 | vue-i18n 11.4 (la bibliothèque officielle de l'écosystème) |
| [svelte/](svelte/src/App.svelte) | Svelte 5.59, Vite 8.4 | svelte-i18n 4.0 (la plus utilisée, compatible Svelte 5 via les stores) |
| [htmx/](htmx/src/server.js) | htmx 2.0, Fastify 5.12, Nunjucks 3.2 | aucune bibliothèque : le serveur lit les mêmes fichiers de textes |

**HTMX, une autre famille** (ajouté après la 1re soutenance, qui jugeait React, Vue et Svelte trop proches).
Les trois premiers construisent la page dans le navigateur. Avec HTMX, c'est le serveur qui rend le HTML
(Fastify et des gabarits Nunjucks) : le navigateur ne reçoit qu'un petit script, htmx, qui envoie le
formulaire et remplace un morceau de la page par le HTML renvoyé. Pas de framework JavaScript ni de build.
La langue est gardée dans un cookie, la liste dans la mémoire du serveur, une par visiteur.

**Angular, écarté sans être codé** : c'est un framework complet (DI, RxJS, CLI propre) dont nous n'utiliserions
qu'une petite partie pour une seule page de builder, avec la courbe d'apprentissage la plus raide des quatre
pour un projet de quelques semaines.

Les apps sont en JavaScript (pas TypeScript) pour garder le PoC minimal. Le choix du langage est le même pour
les 4 et ne change pas la comparaison.

## Relancer

Seul Docker est nécessaire.

```sh
cd poc/frontend
./bench/e2e.sh       # questions 1 et 3 : tests Playwright -> bench/results/e2e.md
./bench/measure.sh   # questions 1 bis, 2 et 4 -> bench/results/measure.md (~2 min)
docker compose --profile e2e down -v
```

Pour voir les écrans : `docker compose up -d --build react vue svelte`, puis http://localhost:5101 (React),
:5102 (Vue), :5103 (Svelte) et :5104 (HTMX). Ajouter `?control=unsafe` affiche le composant de contrôle négatif XSS.

Si les conteneurs ne peuvent pas écrire dans `bench/results/` (`EACCES`, vu sur Fedora), lancer les tests
sans dossier partagé puis récupérer le fichier avec `docker cp`.

## Résultats (29/11/2026, 16 cœurs, 15 Go, Docker 29.9, Playwright 1.65 + Chromium, axe-core 4.14)

HTMX a été ajouté le 10/12/2026. Ce jour-là, les 4 candidats ont été remesurés sur une machine à 20 cœurs :
React, Vue et Svelte donnent exactement les mêmes chiffres, sauf le temps de build.

### 1. Sécurité : un nom piégé peut-il exécuter du code ?

Les mêmes tests Playwright tournent sur les 4 apps ([tests/frontend.spec.js](tests/frontend.spec.js)).

| Test | react | vue | svelte | htmx |
|---|---|---|---|---|
| Interpolation normale : texte affiché littéralement, `window.__xss` reste `undefined` | OK | OK | OK | OK |
| **Contrôle négatif** : l'échappatoire HTML (`dangerouslySetInnerHTML` / `v-html` / `{@html}` / `\| safe`) exécute `onerror` (`window.__xss === 1`) | OK | OK | OK | OK |

Le contrôle négatif prouve que le test est capable de voir une exécution. Si le premier test passe, c'est donc
que les 4 candidats échappent par défaut, et non que le test est aveugle.

La seule porte d'entrée reste l'échappatoire. Peut-on l'interdire avec un lint ? On a lancé la règle sur
chaque code source, avec le composant de contrôle comme cible :

| | react | vue | svelte | htmx |
|---|---|---|---|---|
| Règle (exécutée, pas supposée) | `react/no-danger` | `vue/no-v-html` | `svelte/no-at-html-tags` | aucune |
| Erreurs trouvées | 1, sur `UnsafeControl.jsx` | 1, sur `UnsafeControl.vue` | 1, sur `UnsafeControl.svelte` | non détectée |

Les 3 frameworks offrent la même protection par défaut et la même règle pour bloquer l'échappatoire en CI.
**Sur ce critère, ils sont à égalité.** HTMX protège aussi par défaut (échappement automatique de Nunjucks),
mais l'échappatoire `| safe` est dans les gabarits, qu'ESLint ne lit pas : il faudrait un contrôle maison en CI.

### 2. Sécurité : dépendances

| | react | vue | svelte | htmx |
|---|---|---|---|---|
| Paquets installés (total, outils de build compris) | 228 | 129 | 166 | 56 |
| Paquets installés en prod | 6 | 29 | 52 | 56 |
| `npm audit` HIGH / CRITICAL | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| `npm audit` toutes sévérités | 0 | 0 | 2 moderate (esbuild, via svelte-i18n) | 0 |

« Prod » ne veut pas dire « livré au navigateur ». On a lu l'arbre avec `npm ls --omit=dev` :
- Vue et Svelte déclarent leur **compilateur** comme dépendance de prod (`@vue/compiler-sfc`, `acorn`, `magic-string`…) ;
- `svelte-i18n` embarque **sa CLI** (`esbuild` 0.19, `sade`, `cli-color`, `tiny-glob`), d'où les 2 alertes moderate.

Pour HTMX, les 56 paquets tournent sur le serveur (Fastify, Nunjucks) : le navigateur ne reçoit que `htmx.min.js`.

Rien de tout ça n'arrive dans le JS servi (question 4). C'est de la surface de chaîne d'approvisionnement au
moment du build, pas dans le navigateur.

Autre point vérifié : `eslint-plugin-react` 7.37.5 n'accepte qu'ESLint `^9.7` (champ `peerDependencies` du
lockfile). Le projet React reste donc sur ESLint 9, que npm signale comme « no longer supported ». Vue et Svelte
sont sur ESLint 10.

### 3. Accessibilité, clavier, deux langues

| Test | react | vue | svelte | htmx |
|---|---|---|---|---|
| axe WCAG A/AA (2.0 à 2.2), écran en français : 0 violation | OK | OK | OK | OK |
| axe, écran passé en anglais (`h1` traduit, `<html lang="en">`) : 0 violation | OK | OK | OK | OK |
| axe, message d'erreur affiché (`role="alert"`, `aria-describedby`) : 0 violation | OK | OK | OK | OK |
| **Contrôle négatif** : label du champ supprimé, axe signale `label` | OK | OK | OK | OK |
| Clavier seul : Tab jusqu'au champ, saisie, Entrée, l'élément apparaît dans la liste | OK | OK | OK | OK |

Ici aussi, le contrôle négatif montre que « 0 violation » vient de l'écran et non d'un axe qui ne verrait rien.
**À égalité** sur cet écran simple. Le vrai test d'accessibilité sera le builder (PoC du builder accessible, question d'Evans dans [doc/questions-architecture.md](../../doc/questions-architecture.md)), où les
bibliothèques de composants accessibles (React Aria côté React) feront la différence.

### 4. Coût

| Mesure | react | vue | svelte | htmx |
|---|---|---|---|---|
| Lignes de code (src, index.html, vite.config.js ; serveur compris pour HTMX) | 94 | 81 | 83 | 96 |
| JS servi, brut (Ko) | 277,0 | 130,7 | 103,6 | 52,2 |
| **JS servi, gzip -9 (Ko)** | **86,0** | **46,8** | **35,0** | **16,8** |
| Build Docker sans cache (s), 29/11 puis 10/12 | 16,6 / 18,4 puis 12,8 | 15,7 / 16,5 puis 11,6 | 18,5 / 26,9 puis 13,4 | 10,6 |

Le temps de build varie fortement d'une exécution à l'autre (téléchargements `npm ci`) : il ne départage pas
les candidats. React sert 2,5 fois plus de JS que Svelte pour le même écran, et 5 fois plus que HTMX. En contrepartie,
chaque action HTMX fait un aller-retour au serveur. 86 Ko gzip reste acceptable
pour un builder utilisé sur ordinateur.

## Fiche de preuve sécurité (format `sujet/area-security_evidence.pdf`)

- **Scénario.** Un utilisateur malveillant nomme un workflow `<img src=x onerror="window.__xss=1">`. Ce nom s'affiche dans le client web d'un autre utilisateur (partage, admin) ou dans le sien. Cible : la session du navigateur qui affiche la liste. Sans protection, le JavaScript de l'attaquant s'exécute dans l'origine de l'app (vol de jeton, actions au nom de la victime).
- **Reproduction.** `./bench/e2e.sh`, tests 1 et 2 (aucune donnée réelle).
- **Preuve observée.** Tableau de la question 1, détail brut dans [bench/results/e2e.json](bench/results/e2e.json). Le contrôle négatif (`?control=unsafe`) passe `window.__xss` à 1, l'écran normal le laisse `undefined`.
- **Protection.** L'échappement automatique de l'interpolation (`{x}` en React et Svelte, `{{ x }}` en Vue et dans les gabarits Nunjucks de HTMX), plus une règle de lint qui interdit l'échappatoire (`react/no-danger`, `vue/no-v-html`, `svelte/no-at-html-tags`), vérifiée en question 1.
- **Vérification.** Le même scénario contre l'écran protégé : `window.__xss` reste `undefined` et le nom s'affiche en texte, sur les 4 candidats. Le lint signale 1 erreur, exactement sur le composant de contrôle.
- **Limites.** Les URL contrôlées par l'utilisateur dans `href`/`src` (`javascript:…`) n'ont **pas été testées** : le comportement des 3 frameworks sur ce cas reste à mesurer. Les tests ne couvrent pas non plus le HTML injecté hors framework (`innerHTML` direct, bibliothèques tierces) ni une politique CSP, qui reste à définir dans nginx.

## Lecture provisoire

- Sur la **sécurité XSS** et l'**accessibilité de base**, les 4 candidats sont à égalité. Les tests ne les départagent pas.
- **Svelte** et **Vue** servent nettement moins de JS. En revanche, Svelte tire le plus de paquets en prod (dont 2 alertes moderate via svelte-i18n).
- **React** est le plus lourd à servir et bloqué sur ESLint 9 par son plugin, mais c'est l'écosystème où existent les composants accessibles prévus pour le builder (React Aria). Ce PoC ne l'a pas encore mesuré.

- **HTMX** sert le moins de JS et a l'arbre de dépendances le plus court, mais aucun lint ne bloque son
  échappatoire. Surtout, il suppose que le serveur rende les pages : le back AREA ne sert que du JSON (contrat
  `openapi.yaml`, partagé avec le mobile), et le builder (canvas, panneau de l'étape sélectionnée, insertion des `{{ … }}`)
  demande beaucoup d'interactions sans aller-retour serveur, donc du JavaScript de toute façon.

Le choix devrait se jouer sur le builder accessible et sur les compétences du groupe, que ce PoC ne mesure pas.
Le builder a depuis été codé avec React Aria et React Flow : voir [doc/builder-web.md](../../doc/builder-web.md)
et l'audit [doc/accessibility.md](../../doc/accessibility.md).
