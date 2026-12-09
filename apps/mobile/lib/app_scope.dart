import 'package:flutter/material.dart';

import 'data/api.dart';
import 'data/models.dart';

/// Ce que tous les écrans partagent : la session, le serveur et les actions globales.
/// Un écran le lit avec `AppScope.of(context)` au lieu de recevoir dix paramètres.
class AppScope extends InheritedWidget {
  const AppScope({
    super.key,
    required this.createApi,
    required this.api,
    required this.user,
    required this.server,
    required this.signIn,
    required this.signOut,
    required this.changeLanguage,
    required this.themeMode,
    required this.changeTheme,
    required super.child,
  });

  /// Crée un client pour une adresse de serveur (le vrai, ou le faux en mode démo et dans les tests).
  final AreaApi Function(String server) createApi;

  /// Client connecté, null tant que personne n'est connecté.
  final AreaApi? api;
  final User? user;
  final String server;

  /// À appeler après une connexion réussie : garde le jeton et ouvre l'accueil.
  final Future<void> Function(String server, AreaApi api, User user) signIn;

  /// Révoque la session et revient à l'écran de connexion. Aussi appelé quand le serveur répond 401.
  final Future<void> Function() signOut;
  final void Function(Locale) changeLanguage;

  /// Thème choisi : système (suit le téléphone), clair ou sombre. Comme le réglage « Thème » du web.
  final ThemeMode themeMode;
  final void Function(ThemeMode) changeTheme;

  static AppScope of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!;

  @override
  bool updateShouldNotify(AppScope oldWidget) =>
      api != oldWidget.api || user != oldWidget.user || server != oldWidget.server || themeMode != oldWidget.themeMode;
}
