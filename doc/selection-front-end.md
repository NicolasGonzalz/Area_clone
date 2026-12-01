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

Angular est écarté sans être codé : c'est un framework complet (DI, RxJS, CLI propre), dont nous n'utiliserions
qu'une petite partie pour une seule application de builder, avec la courbe d'apprentissage la plus raide des quatre.

### Preuve pratique

PoC dans [poc/frontend/](../poc/frontend/). Le même écran dans les trois frameworks : une liste de workflows dont
un nom piégé `<img src=x onerror=…>`, un formulaire avec message d'erreur accessible et un sélecteur de langue
fr/en. Les mêmes tests Playwright + axe tournent sur les trois. Relance : `./bench/e2e.sh` puis
`./bench/measure.sh`, seul Docker est nécessaire.

| Critère | React | Vue | Svelte |
|---|---|---|---|
| **Sécurité : XSS par interpolation normale** | bloqué | bloqué | bloqué |
| **Sécurité : contrôle négatif** (l'échappatoire HTML brut exécute bien le script, le test sait le voir) | détecté | détecté | détecté |
| **Sécurité : lint qui interdit l'échappatoire**, exécuté | `react/no-danger` | `vue/no-v-html` | `svelte/no-at-html-tags` |
| **Sécurité : npm audit HIGH / CRITICAL** | 0 / 0 | 0 / 0 | 0 / 0 |
| Paquets installés (total / prod) | 228 / 6 | 129 / 29 | 166 / 52 |
| Accessibilité : violations axe WCAG AA (fr, en, message d'erreur) | 0 | 0 | 0 |
| Accessibilité : parcours au clavier seul | réussi | réussi | réussi |
| JavaScript servi (gzip) | 86 Ko | 47 Ko | 35 Ko |
| Lignes de code | 94 | 81 | 83 |

Mesuré le 29/11/2026. Le détail et les fiches de preuve sécurité sont dans le
[README du PoC](../poc/frontend/README.md).

Lecture : sur la sécurité XSS et l'accessibilité de base, **les trois sont à égalité**. Seul le poids du JavaScript
les sépare, et il compte peu pour un builder utilisé sur ordinateur. Le PoC ne départage donc pas, et le choix se
joue sur le critère suivant.

### Choix

**React 19 + Vite**, avec React Aria pour les composants accessibles, react-i18next et des types générés depuis
`openapi.yaml` (openapi-typescript).

Le critère décisif est le builder. Il demande des composants interactifs complexes (listes réordonnables, menus,
choix de branche) qui doivent rester conformes WCAG AA. React Aria (Adobe) fournit ces composants déjà testés
avec les lecteurs d'écran. Nous ne connaissons pas d'équivalent aussi complet pour Vue ou Svelte. **Cet argument
n'est pas encore mesuré** : le PoC du builder accessible (maquettes passées à axe et au clavier seul, question d'Evans dans
[questions-architecture.md](questions-architecture.md)) doit le confirmer.

Ce qu'on accepte en échange : le bundle le plus lourd des trois (86 Ko gzip contre 35 Ko pour Svelte). Le XSS n'est
pas un critère de choix entre les trois, mais il nous oblige à activer `react/no-danger` en CI.

### Ce qui changerait le choix

| Si | Alors |
|---|---|
| Le PoC du builder accessible montre que React Aria n'apporte rien au builder | Vue 3 redevient un candidat équivalent, plus léger |
| Le client web devait tourner sur des mobiles lents | Svelte, pour le poids du bundle |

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

### Choix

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
