# Client mobile AREA (Flutter)

Application Android en Flutter (Dart). Choix et révision justifiés dans
[doc/selection-front-end.md](../../doc/selection-front-end.md).

D'après le sujet, le mobile **consulte et pilote** les workflows : il les liste, les active ou les désactive et montre
ce qu'ils ont fait. Le builder est sur le web uniquement.

## Organisation

```
lib/
├── main.dart                 point d'entrée : langue, session (reprise au démarrage, déconnexion)
├── app_scope.dart            session et actions partagées par tous les écrans
├── theme.dart                couleurs, arrondis et polices du web (tokens.css), thème clair et sombre
├── data/
│   ├── api.dart              appels au serveur (contrat apps/server/openapi.yaml), jeton en Bearer
│   ├── models.dart           une classe par schéma du contrat
│   ├── session_store.dart    jeton dans le stockage sécurisé (Keystore), adresse du serveur dans les préférences
│   ├── server_check.dart     vérification de l'adresse du serveur (GET /health)
│   └── validation.dart       règles des champs (email, 12 caractères minimum)
├── screens/                  un fichier par écran
├── widgets/
│   ├── brand.dart            logo AREA et icônes Google / GitHub, mêmes dessins que le web
│   ├── errors.dart           message lisible pour chaque erreur du serveur
│   ├── form.dart             libellé de champ, bandeau d'erreur, séparateur « ou », lien connexion / inscription
│   ├── format.dart           affichage des dates
│   ├── layout.dart           carte, en-tête de page, badge d'état
│   ├── load_view.dart        chargement / erreur / réessayer
│   └── switches.dart         choix de la langue et du thème
└── l10n/app_en.arb, app_fr.arb  textes EN / FR (le reste de lib/l10n est généré)
assets/fonts/                 Inter et Space Grotesk, les polices du web (licence SIL OFL)
assets/legal/                 textes légaux, copie de apps/web/src/shared/legal (un test vérifie la copie)
android/app/src/main/res/xml/network_security_config.xml  HTTP en clair refusé sauf 10.0.2.2 et localhost
test/widget_test.dart         tests des écrans et du client HTTP
```

## Même style que le web

Couleurs, polices, arrondis, logo, libellés FR / EN et thème Système / Clair / Sombre sont repris du web
(`apps/web/src/shared/styles/tokens.css`, `shared/ui/`, fichiers de traduction). Si le web change ses couleurs,
mettre à jour `AreaColors` dans `lib/theme.dart`.

## Écrans

| Écran | Routes du serveur | État côté serveur |
|---|---|---|
| Connexion (email + mot de passe) | `POST /auth/token`, `GET /me` | Disponible, testé de bout en bout |
| Connexion Google (OIDC + PKCE, voir plus bas) | `GET /auth/oidc/google/authorize?client=mobile`, `POST /auth/oidc/exchange` | Disponible ; le serveur doit avoir `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` |
| Inscription, avec acceptation des conditions | `POST /auth/register` | Disponible, testé de bout en bout |
| Workflows, avec activer / désactiver | `GET /workflows`, `POST /workflows/{id}/enable` et `/disable` | Disponible |
| Exécutions d'un workflow, puis détail étape par étape | `GET /workflows/{id}/runs`, `GET /runs/{id}` | Disponible |
| Services : catalogue, état, déconnexion | `GET /about.json`, `GET /connections`, `DELETE /connections/{service}` | Disponible (Météo, Discord, GitHub). Connecter un service se fait depuis le web |
| Compte : email, serveur, langue, pages légales, déconnexion | `GET /me`, `POST /auth/logout` | Disponible |

## Captures

Prises sur l'émulateur Android 16 (écran 1080 × 2400), branché sur le vrai serveur (`docker compose up`) avec un
compte de test. L'historique vient de runs ajoutés à la main en base (sans clé OpenWeather, le worker n'en produit pas).
Sans serveur, `flutter run --release -t test/screenshot_main.dart` lance l'app sur le faux serveur des tests.

| Connexion | Inscription | Mes AREA |
|---|---|---|
| ![Connexion](docs/screenshots/01-connexion.png) | ![Inscription](docs/screenshots/02-inscription.png) | ![Mes AREA](docs/screenshots/03-workflows.png) |

| Exécutions d'un workflow | Détail d'une exécution | Services |
|---|---|---|
| ![Exécutions](docs/screenshots/04-executions.png) | ![Détail](docs/screenshots/05-detail-execution.png) | ![Services](docs/screenshots/06-services.png) |

| Paramètres | Paramètres, thème sombre | Mes AREA, thème sombre |
|---|---|---|
| ![Paramètres](docs/screenshots/07-parametres.png) | ![Paramètres sombre](docs/screenshots/08-parametres-sombre.png) | ![Mes AREA sombre](docs/screenshots/09-workflows-sombre.png) |

## Connexion Google

Le serveur mène l'OIDC avec Google ; entre l'app et le serveur, PKCE protège le code renvoyé à l'app
(`lib/data/google_login.dart`, [ADR-0010](../../doc/adr/0010-login-oidc-web-et-mobile.md)) :

1. l'app tire un secret `code_verifier` et n'envoie que son empreinte SHA-256 (`code_challenge`), avec un `state` aléatoire ;
2. la page Google s'ouvre dans un Custom Tab ; au retour, le serveur renvoie vers `area://auth/callback?code=…&state=…` ;
3. l'app refuse un `state` différent du sien, puis échange le code avec le secret (`POST /auth/oidc/exchange`).

Un code intercepté ne sert à rien sans le secret. Limite connue : une autre app peut déclarer le schéma `area://`
(voir l'ADR). Sur l'écran d'inscription, le bouton exige la case des conditions, comme le serveur.

Pas encore faits :

- **Connecter un service depuis le mobile** : `/connections/{service}/authorize` est réservé au web dans le contrat
  (cookie lié au navigateur). Il faut une variante mobile, sur le modèle de l'échange OIDC, sinon les services ne
  comptent pas pour le mobile.

Si la session expire (réponse 401), l'application revient à l'écran de connexion.

## Lancer

Prérequis : Flutter (stable) et le SDK Android.

```sh
cd apps/mobile
flutter pub get
flutter test                  # tests (faux serveur en mémoire : test/fake_api.dart)
flutter run                   # lance l'app sur l'émulateur ou le téléphone branché
flutter build apk --release   # APK : build/app/outputs/flutter-apk/app-release.apk
```

### APK avec Docker Compose (sans installer Flutter)

```sh
docker compose up --build -d      # à la racine du repo
```

Le service `mobile` construit l'APK de release (image `apps/mobile/Dockerfile` : JDK 17, Flutter 3.47.2, SDK
Android), le dépose dans le volume `apk`, puis s'arrête. Le web le sert sur **http://localhost:8081/client.apk**.
Le premier build prend plusieurs minutes (téléchargement du SDK Flutter et des outils Android).

Depuis l'émulateur, l'adresse par défaut `http://10.0.2.2:8080` pointe vers le serveur de la machine hôte
(`docker compose up` à la racine du repo).

> `flutter analyze` plante si le chemin du dossier contient un accent (ex. `3année`). Copier le projet dans un
> chemin sans accent pour l'analyser.
