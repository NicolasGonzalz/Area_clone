# PoC mobile : Kotlin + Jetpack Compose

Code exploratoire qui appuie la partie mobile de [doc/selection-front-end.md](../../doc/selection-front-end.md).

Un seul écran :

- un champ pour l'adresse du serveur, gardée dans les préférences de l'application ;
- un bouton qui appelle `GET {serveur}/health` (délais de 3 s) ;
- le résultat, annoncé par TalkBack (`liveRegion`).

Textes en anglais et en français selon la langue du téléphone. HTTP en clair refusé sauf vers `10.0.2.2` et
`localhost` ([network_security_config.xml](app/src/main/res/xml/network_security_config.xml)).

## Relancer

Prérequis : JDK 17 ou plus récent et le SDK Android (plateforme 36).

```sh
cd poc/mobile
echo "sdk.dir=$HOME/Android/Sdk" > local.properties   # chemin du SDK Android
./gradlew assembleDebug                                 # APK : app/build/outputs/apk/debug/app-debug.apk
```

Pour tester l'appel, lancer le PoC back-end (`cd poc/backend && docker compose up -d`) puis installer l'APK sur
un émulateur. L'adresse par défaut `http://10.0.2.2:3001` pointe vers le serveur Fastify de la machine hôte.

## Résultat (30/11/2026)

- Build `assembleDebug` réussi en 40 s (AGP 8.11.1, Kotlin 2.2.20, Compose BOM 2025.06.00).
- APK de debug : 9,3 Mo, sans minification.
