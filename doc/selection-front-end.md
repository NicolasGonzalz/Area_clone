# Document de sélection front-end

Ce document couvre les deux clients : le client web et le client mobile. Les deux ne parlent qu'au serveur, à travers
le contrat `openapi.yaml`. Ils n'échangent rien entre eux.

## Web

### Besoin

Ce que le sujet exige du client web :

- il contient le **builder** de workflows, seul endroit où l'on construit et édite les workflows et le mapping `{{ … }}` ;
- **WCAG AA** (rapport d'audit commité) et **deux langues** sur tout le flux principal, aucune chaîne en dur ;
- catalogue construit depuis l'endpoint de découverte, appels typés depuis `openapi.yaml` ;
- pas de framework full-stack (Next.js, Nuxt), déconseillés par le sujet.

### Candidats

| Candidat | Versions testées | i18n |
|---|---|---|
| React + Vite | React 19.3, Vite 8.4 | react-i18next |
| Vue 3 + Vite | Vue 3.5, Vite 8.4 | vue-i18n |
| Svelte 5 + Vite | Svelte 5.59, Vite 8.4 | svelte-i18n |
| HTMX + rendu serveur | htmx 2.0, Fastify 5.12, Nunjucks 3.2 | textes lus par le serveur |

React, Vue et Svelte sont de la même famille : la page est construite dans le navigateur par un framework
JavaScript. Après la 1re soutenance, qui les jugeait trop proches, on a ajouté une approche d'une autre
famille : **HTMX**. Le serveur rend le HTML (Fastify et des gabarits Nunjucks), et le navigateur ne reçoit
qu'un petit script qui envoie les formulaires et remplace des morceaux de page par le HTML renvoyé.

Angular est écarté sans être codé : c'est un framework complet (DI, RxJS, CLI propre), dont nous n'utiliserions
qu'une petite partie pour une seule application de builder, avec la courbe d'apprentissage la plus raide.

### Preuve pratique

PoC dans [poc/frontend/](../poc/frontend/). Le même écran chez les quatre candidats : une liste de workflows dont
un nom piégé `<img src=x onerror=…>`, un formulaire avec message d'erreur accessible et un sélecteur de langue
fr/en. Les mêmes tests Playwright + axe tournent sur les quatre. Relance : `./bench/e2e.sh` puis
`./bench/measure.sh`, seul Docker est nécessaire.

| Critère | React | Vue | Svelte | HTMX |
|---|---|---|---|---|
| **Sécurité : XSS par interpolation normale** | bloqué | bloqué | bloqué | bloqué |
| **Sécurité : contrôle négatif** (l'échappatoire HTML brut exécute bien le script, le test sait le voir) | détecté | détecté | détecté | détecté |
| **Sécurité : lint qui interdit l'échappatoire**, exécuté | `react/no-danger` | `vue/no-v-html` | `svelte/no-at-html-tags` | aucun (gabarits hors ESLint) |
| **Sécurité : npm audit HIGH / CRITICAL** | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Paquets installés (total / prod) | 228 / 6 | 129 / 29 | 166 / 52 | 56 / 56 (côté serveur) |
| Accessibilité : violations axe WCAG AA (fr, en, message d'erreur) | 0 | 0 | 0 | 0 |
| Accessibilité : parcours au clavier seul | réussi | réussi | réussi | réussi |
| JavaScript servi (gzip) | 86 Ko | 47 Ko | 35 Ko | 17 Ko |
| Lignes de code | 94 | 81 | 83 | 96 (serveur compris) |

Mesuré le 29/11/2026, HTMX ajouté et les quatre remesurés le 10/12/2026 (mêmes chiffres pour les trois premiers). Le détail et les fiches de preuve sécurité sont dans le
[README du PoC](../poc/frontend/README.md).

Lecture : sur la sécurité XSS et l'accessibilité de base, **les quatre sont à égalité**. Le poids du JavaScript les
sépare, et HTMX est le plus léger, mais il compte peu pour un builder utilisé sur ordinateur. HTMX a deux limites
que l'écran du PoC montre déjà : aucun lint ne bloque son échappatoire `| safe`, et chaque action passe par le
serveur. Le PoC ne départage donc pas sur les chiffres, et le choix se joue sur le critère suivant.

### Choix

**React 19 + Vite + React Aria + react-i18next + TanStack Query + React Router.**

| Rôle | Outil |
|---|---|
| Interface | React 19, TypeScript |
| Build et serveur de dev | Vite |
| Composants accessibles | React Aria Components |
| Deux langues | react-i18next |
| Appels API, cache, nouvelles tentatives | TanStack Query |
| Navigation | React Router |
| Types des appels | générés depuis `openapi.yaml` (openapi-typescript) |
| Canvas du builder | React Flow (`@xyflow/react`) |

Le critère décisif est le builder. Il demande des composants interactifs complexes (canvas de nœuds, menus,
choix de branche, insertion des valeurs `{{ … }}` pendant la saisie) qui doivent rester conformes WCAG AA.
React Aria (Adobe) fournit ces composants déjà testés avec les lecteurs d'écran. Nous ne connaissons pas
d'équivalent aussi complet pour Vue ou Svelte. Le builder est maintenant codé avec React Aria et React Flow :
il se pilote entièrement au clavier, ce que vérifient ses tests Vitest et l'audit WCAG
([accessibility.md](accessibility.md)). Sa forme est expliquée dans [builder-web.md](builder-web.md).

**Pourquoi pas HTMX.** Le back AREA ne sert que du JSON, décrit par `openapi.yaml` et partagé avec le client
mobile. Avec HTMX, il faudrait un serveur de plus qui rende les pages, ou faire rendre du HTML au back. Et le
builder (canvas, panneau de l'étape sélectionnée, insertion des valeurs `{{ … }}`) demande beaucoup d'interactions sans
aller-retour serveur, donc du JavaScript de toute façon. HTMX garderait son avantage de poids sur les écrans
simples, pas sur celui qui compte le plus.

Ce qu'on accepte en échange : le bundle le plus lourd des quatre (86 Ko gzip, contre 35 Ko pour Svelte et 17 Ko pour HTMX). Le XSS n'est
pas un critère de choix entre les quatre, mais il nous oblige à activer `react/no-danger` en CI.

### Ce qui changerait le choix

| Si | Alors |
|---|---|
| Le PoC du builder accessible montre que React Aria n'apporte rien au builder | Vue 3 redevient un candidat équivalent, plus léger |
| Le client web devait tourner sur des mobiles lents | Svelte, pour le poids du bundle |
| Le client web ne servait qu'à lister et activer des workflows, sans builder | HTMX, avec le rendu côté serveur et le moins de JavaScript |

## Mobile

### Besoin

Ce que le sujet exige du client mobile :

- cible **Android** (iOS en bonus, non visé) ;
- **adresse du serveur configurable** par l'utilisateur ;
- connexion locale et **OIDC**, liaison des services en **OAuth2** ;
- lister, activer, désactiver les workflows et voir leur historique (pas de builder) ;
- **WCAG AA** et **deux langues** sur tout le flux principal ;
- un **APK installable** produit par le stack Docker Compose.

L'encadrement attend un client **natif**.

### Candidats

| Candidat | Langage | UI | Natif |
|---|---|---|---|
| Kotlin + Jetpack Compose | Kotlin | Composants Android | Oui |
| React Native (Expo) | TypeScript | Composants natifs pilotés par un moteur JS | Non : couche JavaScript |
| Flutter | Dart | Moteur de rendu propre, pas les composants Android | Non : rendu Skia/Impeller |

### Critères

| Critère | Kotlin + Compose | React Native (Expo) | Flutter |
|---|---|---|---|
| **Natif (exigence encadrement)** | ✅ | ❌ | ❌ |
| **Sécurité : stockage des tokens** | Android Keystore directement | Module tiers (`expo-secure-store`) qui appelle le Keystore | Plugin tiers (`flutter_secure_storage`) |
| **Sécurité : OIDC / OAuth2 avec PKCE** | AppAuth-Android, bibliothèque de référence de l'OpenID Foundation | `expo-auth-session` | `flutter_appauth` (enveloppe d'AppAuth) |
| **Sécurité : trafic réseau** | `network_security_config` natif, contrôle fin par domaine | Même fichier, à configurer dans le projet natif généré | Même fichier, côté Android du projet |
| **Sécurité : dépendances** | Peu de dépendances, toutes Google/JetBrains | Arbre npm large, en plus des dépendances Android | Arbre pub + Android |
| **Accessibilité (TalkBack)** | Sémantique Compose transmise directement à TalkBack | Bonne, via les props `accessibility*` | Bonne, via `Semantics`, mais arbre d'accessibilité reconstruit par le moteur |
| **i18n** | Ressources Android (`values-fr/`), choix automatique selon la langue du téléphone | `i18next` | `intl` / ARB |
| **Client API depuis `openapi.yaml`** | `openapi-generator` cible `kotlin` (Retrofit) | Même générateur que le web (TypeScript) | Générateur `dart` |
| **Build de l'APK dans Docker** | Gradle + SDK Android, outillage officiel | `expo prebuild` puis Gradle, avec Node en plus | SDK Flutter + SDK Android |
| **Partage de code avec le web** | Aucun | Langage et client API partagés | Aucun |
| **Courbe d'apprentissage pour l'équipe** | Nouveau langage pour le responsable mobile | TypeScript déjà utilisé côté serveur et web | Nouveau langage (Dart) |

### Preuve pratique

PoC minimal dans [poc/mobile/](../poc/mobile/), en Kotlin + Compose. Il vérifie les points du sujet qui touchent
directement au choix de la techno :

- **Adresse du serveur configurable** : champ texte, valeur gardée dans les préférences de l'application.
- **Appel au serveur** : `GET {serveur}/health` vers le PoC back-end, hors du thread UI, avec des délais bornés à 3 s.
- **Deux langues** : `values/strings.xml` (anglais) et `values-fr/strings.xml` (français), choisis selon la langue du téléphone.
- **Accessibilité** : le champ est étiqueté pour TalkBack, et le statut est une `liveRegion` annoncée à chaque changement.
- **Sécurité réseau** : HTTP en clair **refusé par défaut**. Il n'est autorisé que vers `10.0.2.2` (l'hôte vu depuis l'émulateur) et `localhost`.

Ce que le PoC ne couvre pas encore : l'authentification OIDC avec AppAuth, le stockage des tokens dans le Keystore
et le client généré depuis `openapi.yaml`. React Native et Flutter n'ont pas été prototypés : ils ont été écartés
sur le critère « natif » avant tout test.

### Constat à reporter dans le plan

Le PoC montre un vrai problème de conception. Android refuse le HTTP en clair par défaut. Or le sujet demande une
adresse de serveur saisie par l'utilisateur, et une démo en réseau local se fait souvent en HTTP sur une adresse
du type `192.168.x.x`. Trois options :

1. servir le stack en **HTTPS** (certificat local ajouté au téléphone) ;
2. autoriser le clair **uniquement dans le build de debug** ;
3. autoriser le clair partout (rejeté : un token OAuth circulerait en clair).

À trancher avant le MVP, avec le responsable de l'infra.

### Choix initial (30/11), remplacé le 09/12

> Ce choix a été révisé : voir [Révision du 09/12](#révision-du-0912--passage-à-flutter) plus bas.

**Kotlin + Jetpack Compose**, avec Retrofit généré depuis `openapi.yaml` et AppAuth-Android pour OIDC et OAuth2.

C'est la seule option native, exigence de l'encadrement. C'est aussi celle qui donne l'accès le plus direct aux
mécanismes de sécurité (Keystore, configuration réseau) et d'accessibilité (TalkBack) d'Android, sans
couche intermédiaire.

Ce qu'on accepte en échange : aucun code partagé avec le web, et un langage de plus dans le projet (Kotlin, en
plus de TypeScript). Le contrat `openapi.yaml` limite ce coût : chaque client génère son propre code d'appel à
partir de la même description.

### Ce qui changerait le choix

| Si | Alors |
|---|---|
| L'encadrement accepte un client non natif | React Native (Expo) devient intéressant pour partager le client API avec le web |
| iOS devient un objectif | Réévaluer Flutter ou React Native (une base pour deux plateformes) |

### Révision du 09/12 : passage à Flutter

**Décision : le client mobile passe de Kotlin + Jetpack Compose à Flutter** ([ADR-0013](adr/0013-client-mobile-flutter.md)). Le sujet autorise ce changement :
« une décision peut changer quand des preuves l'invalident, à condition que le changement, sa raison et ses
conséquences soient documentés ». Les preuves sont ci-dessous : le même écran a été écrit dans les deux
technologies, puis l'application complète en Flutter.

#### Pourquoi le critère « natif » ne tranche plus

1. **Il ne vient pas du sujet.** Le sujet demande un client qui cible Android et produit un APK installable. Il
   n'impose ni langage ni framework.
2. **Flutter produit du code natif.** En release, le Dart est compilé à l'avance (AOT) en code machine ARM. Il n'y
   a pas d'interpréteur JavaScript comme dans React Native. Ce qui diffère de Compose, c'est le rendu : Flutter
   dessine ses propres widgets au lieu d'utiliser ceux d'Android.
3. **Ce rendu propre est un avantage pour nous** (voir plus bas) : l'application a le même aspect que le web, sur
   toutes les versions d'Android.

#### Ce que Flutter apporte au projet

| Avantage | Ce que ça change concrètement |
|---|---|
| **Une seule base pour Android et iOS** | Le bonus iOS du sujet devient atteignable sans réécrire l'app : il suffit d'ajouter le dossier `ios/` et de compiler sur un Mac. Les plugins choisis existent sur les deux plateformes (`flutter_secure_storage` utilise le Keystore sur Android et le Keychain sur iOS). Avec Kotlin, iOS demanderait une deuxième application en Swift. |
| **Même apparence que le web** | Flutter dessine chaque pixel lui-même. Les couleurs, arrondis et polices de `tokens.css` sont repris tels quels dans `lib/theme.dart`, en clair et en sombre. Le rendu ne dépend pas de la surcouche du constructeur du téléphone. |
| **Tests rapides, sans émulateur** | `flutter test` lance l'application complète en mémoire : connexion, reprise de session, déconnexion, thème, activation d'un workflow, détail d'une exécution, inscription. 15 tests en environ 3 s, sans téléphone ni émulateur, donc faciles à lancer en CI. En Compose, les tests d'interface demandent un émulateur ou Robolectric. |
| **Hot reload** | Un changement d'écran se voit en environ 1 s, contre environ 20 s de rebuild en Kotlin. Cela compte pour caler l'interface sur les maquettes du web. |
| **Un seul langage à défendre** | Tout l'écran est en Dart. En Kotlin, il faut aussi lire le Manifest, les ressources XML et la configuration Gradle. Chaque membre doit pouvoir expliquer son code en soutenance : moins de notions, c'est un code mieux maîtrisé. |
| **Langue et thème changés dans l'app** | Le choix FR / EN et clair / sombre est une simple variable de l'application, enregistrée dans les préférences. En Kotlin, changer la langue sans passer par les réglages du téléphone demande AppCompat et un service déclaré dans le Manifest. |
| **Traductions vérifiées à la compilation** | Les textes sont dans deux fichiers ARB (`app_fr.arb`, `app_en.arb`). Une clé manquante ou mal écrite donne une erreur de compilation, pas un texte vide à l'écran. |
| **Accessibilité testable** | Les widgets `Semantics` (libellés, titres, `liveRegion` pour les messages d'erreur) sont vérifiés dans les tests, comme le reste de l'écran. |

#### Preuve : le même écran de connexion dans les deux technologies

Même maquette (`sujet/Mobile · Connexion.pdf`), mêmes fonctions : adresse du serveur vérifiée par `GET /health`,
champs avec erreurs, sélecteur FR / EN, Google et GitHub, accessibilité. Mesuré le 09/12 sur la même machine.

| | Kotlin + Compose | Flutter |
|---|---|---|
| Langages à lire pour comprendre l'écran | Kotlin, XML (Manifest, ressources, réseau), Gradle (Kotlin DSL) | Dart (plus un XML de configuration réseau) |
| Fichiers écrits à la main | 10 | 6 (4 Dart, 2 traductions) + 1 XML réseau |
| Lignes écrites à la main | 484 Kotlin + 108 XML + 59 Gradle = 651 | 501 Dart + 49 traductions = 550 |
| Changer la langue dans l'app | Dépendance AppCompat, service dans le Manifest, `AppCompatActivity` | Une variable `locale` dans l'app |
| Voir un changement | Rebuild (environ 20 s) | Hot reload (environ 1 s) |
| Tests de l'écran | Aucun écrit | 3 tests (`flutter test`) |
| Premier build | 22 s (caches Gradle déjà remplis) | 225 s (téléchargements du premier build compris) |
| Taille de l'APK de release | 6,5 Mo (PoC : écran de connexion seul) | 19,1 Mo pour arm64 (application complète, un APK par architecture avec `--split-per-abi`) |

#### Résultat après la bascule

L'application Flutter couvre maintenant tout le périmètre mobile du sujet côté interface : connexion et
inscription (avec acceptation des conditions), adresse du serveur configurable et vérifiée, liste des workflows
avec activation et désactivation, historique des exécutions et détail de chaque étape, état des services,
paramètres (langue, thème, documents légaux, déconnexion). Le parcours de connexion a été vérifié de bout en bout
contre le vrai serveur. Les textes légaux sont la copie exacte de ceux du web, et un test vérifie qu'ils restent
identiques.

#### Ce qui ne change pas

- **Sécurité** : le jeton est stocké avec `flutter_secure_storage`, qui s'appuie sur l'Android Keystore. Le login
  OIDC passe par le navigateur (`flutter_web_auth_2`) et non par `flutter_appauth` : c'est le serveur qui mène
  l'OIDC avec Google, l'app n'a qu'à ouvrir la page et recevoir le retour `area://` ([ADR-0013](adr/0013-client-mobile-flutter.md)).
- **Configuration réseau** : le même `network_security_config.xml` refuse le HTTP en clair, sauf vers `10.0.2.2` et
  `localhost`. L'application affiche une raison claire quand le serveur est refusé.
- **Contrat** : les appels et les modèles suivent `openapi.yaml`, une classe par schéma. Le client est écrit à la
  main pour l'instant ; des tests vérifient l'en-tête `Authorization: Bearer` et le corps des requêtes.

#### Points à surveiller

- **Plugins tiers** pour le stockage sécurisé et OIDC : une couche de plus entre l'app et Android, à suivre dans le
  scan des dépendances (SEC-DEPS).
- **Taille de l'APK** : environ 19 Mo contre environ 7 Mo en Kotlin, car Flutter embarque son moteur de rendu.
  C'est acceptable pour une application installée une fois, mais à garder en tête.
- **Coût de la bascule** : environ 2 jours pour refaire le PoC et le premier écran. Le PoC Kotlin
  ([poc/mobile/](../poc/mobile/)) reste dans le repo comme trace de l'exploration.

#### Ce qui changerait le choix

| Si | Alors |
|---|---|
| Une fonction Android n'est pas disponible en plugin Flutter (notification système, widget d'écran d'accueil) | L'écrire en Kotlin dans le dossier `android/`, appelée depuis Dart par un canal de plateforme |
| L'encadrement impose explicitement Kotlin | Revenir au PoC Kotlin : les écrans Flutter servent de maquette fonctionnelle |
