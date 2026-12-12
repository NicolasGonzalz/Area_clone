# Construit l'APK Android de release, puis le dépose dans le volume partagé avec le web (compose.yaml).
# Versions fixées pour un build reproductible : la même que le CI et que le poste de développement.

FROM eclipse-temurin:17-jdk-jammy AS build
ARG FLUTTER_VERSION=3.47.2
ARG ANDROID_CMDLINE_TOOLS=17093898
ENV ANDROID_HOME=/opt/android-sdk
ENV PATH=/opt/flutter/bin:/opt/android-sdk/cmdline-tools/latest/bin:$PATH

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl unzip xz-utils git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# SDK Flutter (contient Dart). L'outil flutter lit sa version avec git.
RUN curl -fsSL "https://storage.googleapis.com/flutter_infra_release/releases/stable/linux/flutter_linux_${FLUTTER_VERSION}-stable.tar.xz" \
  | tar -xJ -C /opt \
 && git config --global --add safe.directory /opt/flutter

# SDK Android : outils en ligne de commande, licences, puis les paquets demandés par Flutter 3.47.2
# (compileSdk 36, NDK 28.2.13676358 : valeurs par défaut de flutter.compileSdkVersion et flutter.ndkVersion).
RUN mkdir -p "$ANDROID_HOME/cmdline-tools" \
 && curl -fsSL -o /tmp/tools.zip "https://dl.google.com/android/repository/commandlinetools-linux-${ANDROID_CMDLINE_TOOLS}_latest.zip" \
 && unzip -q /tmp/tools.zip -d "$ANDROID_HOME/cmdline-tools" \
 && mv "$ANDROID_HOME/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest" \
 && rm /tmp/tools.zip \
 && yes | sdkmanager --licenses > /dev/null \
 && sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0" "ndk;28.2.13676358" > /dev/null

WORKDIR /app
# Dépendances d'abord : cette étape reste en cache tant que pubspec ne change pas.
COPY pubspec.yaml pubspec.lock ./
RUN flutter pub get --no-example
COPY . .
RUN flutter build apk --release

# Image finale minuscule : elle ne contient que l'APK et le copie dans le volume au démarrage.
FROM alpine:3.21
COPY --from=build /app/build/app/outputs/flutter-apk/app-release.apk /client.apk
CMD ["cp", "/client.apk", "/apk/client.apk"]
