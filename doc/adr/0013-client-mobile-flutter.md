# ADR-0013 : Client mobile en Flutter (au lieu de Kotlin + Compose), login Google par navigateur et `area://`

- **Date** : 09/12/2026, complété le 13/12/2026 (login Google)
- **Statut** : Acceptée, implémentée (`apps/mobile`, #89 pour le login Google)
- **Décidé par** : Nicolas, présenté au groupe
- **Remplace** : le choix initial du 30/11 dans [selection-front-end.md](../selection-front-end.md#choix-initial-3011-remplacé-le-0912)

## Pourquoi un ADR
C'est le seul changement de technologie du projet, après un PoC et une première version dans l'autre technologie.
Le sujet accepte qu'une décision change « quand des preuves l'invalident », à condition de documenter la raison et
les conséquences. La comparaison complète, mesures comprises, est dans
[selection-front-end.md, révision du 09/12](../selection-front-end.md#révision-du-0912--passage-à-flutter) ; cet
ADR en garde la décision et ce qu'elle a changé dans le code.

## Contexte
- Le 30/11, Kotlin + Jetpack Compose a été retenu sur un seul critère décisif : « natif », demandé à l'oral par
  l'encadrement. Le sujet, lui, demande seulement un client qui cible Android et un APK installable.
- Le responsable mobile ne connaissait ni Kotlin ni Android. Le PoC a montré qu'un seul écran demande trois
  langages à lire (Kotlin, XML, Gradle).
- Le 09/12, le même écran de connexion a été écrit dans les deux technologies sur la même maquette.

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet | Choix |
|---|---|---|---|
| Garder Kotlin + Compose | Kotlin, XML et Gradle pour chaque écran ; tests d'interface sur émulateur ou Robolectric | Plus de notions à maîtriser et à défendre seul en soutenance ; tests plus lents à lancer en CI | Écartée |
| React Native (Expo) | Client API partagé avec le web en TypeScript | Couche JavaScript entre l'app et Android, `expo prebuild` en plus dans le build Docker ; pas prototypé | Écartée |
| **Flutter** | Tout en Dart ; rendu identique au web ; tests de l'app complète sans émulateur | APK plus lourd, plugins tiers pour le stockage sécurisé et le navigateur | **Retenue** |

## Décision
- **Flutter** (Dart compilé AOT en code ARM en release), Android uniquement pour l'instant.
- **Même apparence que le web** : les valeurs de `tokens.css` sont reprises dans `lib/theme.dart`.
- **Session** : jeton Bearer ([ADR-0009](0009-cookie-web-bearer-mobile.md)) gardé avec `flutter_secure_storage`
  (Android Keystore).
- **HTTP en clair** refusé sauf vers `10.0.2.2` et `localhost` (`network_security_config.xml`).
- **Login Google (13/12)** : `flutter_web_auth_2` plutôt que `flutter_appauth`, prévu au départ. AppAuth sert
  quand l'application est elle-même le client OAuth de Google. Ici, c'est le serveur qui mène l'OIDC
  ([ADR-0010](0010-login-oidc-web-et-mobile.md)) : l'app a seulement besoin d'ouvrir une page dans un Custom Tab
  et de recevoir le retour `area://auth/callback`. Le PKCE entre l'app et le serveur est écrit à la main en
  40 lignes (`lib/data/google_login.dart`) : `code_verifier` tiré par `Random.secure()`, empreinte SHA-256,
  `state` vérifié au retour.

## Conséquences acceptées
- **Taille de l'APK** : 56 Mo en universel (trois architectures), environ 19 Mo par architecture, contre environ
  7 Mo pour le PoC Kotlin. Flutter embarque son moteur de rendu.
- **Plugins tiers** (`flutter_secure_storage`, `flutter_web_auth_2`) entre l'app et Android : à suivre dans le scan
  des dépendances (SEC-DEPS).
- **Schéma `area://`** : une autre application peut le déclarer. Le PKCE rend inutile un code intercepté, mais pas
  une application malveillante qui lance son propre login (limite détaillée dans l'ADR-0010). Les App Links
  (`https://` vérifié) seraient la vraie réponse, au prix d'un domaine public.
- **Coût de la bascule** : environ 2 jours. Le PoC Kotlin reste dans [poc/mobile/](../../poc/mobile/) comme trace.
- **Bonus iOS** : devient atteignable sans réécriture (dossier `ios/` et un Mac), non prévu au planning.

## Preuves
- Comparaison mesurée sur le même écran : lignes, fichiers, langages, temps de build, taille de l'APK
  ([selection-front-end.md](../selection-front-end.md#preuve--le-même-écran-de-connexion-dans-les-deux-technologies)).
- `apps/mobile/test/widget_test.dart` : 21 tests de l'application complète en environ 4 s, sans émulateur, dont 5
  sur le login Google (empreinte PKCE comparée à une valeur calculée à part, `state` différent refusé, erreur du
  serveur transmise, paramètres envoyés à `/auth/oidc/google/authorize`).
- APK construit par `docker compose up` et servi sur `/client.apk`, installé et lancé sur l'émulateur Android 16
  le 12/12 ; écrans vérifiés contre le vrai serveur le 13/12
  ([captures](../../apps/mobile/README.md#captures)).
