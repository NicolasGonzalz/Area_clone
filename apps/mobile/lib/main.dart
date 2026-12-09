import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import 'app_scope.dart';
import 'data/api.dart';
import 'data/fake_api.dart';
import 'data/models.dart';
import 'data/session_store.dart';
import 'l10n/app_localizations.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';
import 'theme.dart';

/// `flutter run --dart-define=FAKE_API=true` : données de démonstration, sans serveur.
const _useFakeApi = bool.fromEnvironment('FAKE_API');

/// Point d'entrée : Flutter appelle main() au démarrage de l'app.
void main() {
  runApp(AreaApp(createApi: _useFakeApi ? (_) => FakeAreaApi() : HttpAreaApi.new));
}

/// Racine de l'app. Garde la langue choisie et la session (qui est connecté, sur quel serveur).
class AreaApp extends StatefulWidget {
  const AreaApp({super.key, required this.createApi, this.store = const SessionStore()});

  final AreaApi Function(String server) createApi;
  final SessionStore store;

  @override
  State<AreaApp> createState() => _AreaAppState();
}

class _AreaAppState extends State<AreaApp> {
  // Permet de fermer tous les écrans ouverts quand la session se termine.
  final _navigator = GlobalKey<NavigatorState>();

  // null = langue du téléphone. Quand l'utilisateur choisit FR ou EN, on la remplace.
  Locale? _locale;
  ThemeMode _themeMode = ThemeMode.system;

  bool _restoring = true; // vrai pendant la relecture de la session au démarrage
  String _server = SessionStore.defaultServer;
  AreaApi? _api;
  User? _user;

  @override
  void initState() {
    super.initState();
    _restoreSession();
  }

  /// Au démarrage : si un jeton est gardé et toujours valide, on ouvre directement l'accueil.
  Future<void> _restoreSession() async {
    final server = await widget.store.readServer();
    final themeMode = await widget.store.readTheme();
    final token = await widget.store.readToken();
    AreaApi? api;
    User? user;
    if (token != null) {
      api = widget.createApi(server)..token = token;
      try {
        user = await api.me();
      } on ApiException catch (error) {
        if (error.isUnauthorized) await widget.store.clearToken(); // jeton expiré ou révoqué
        api = null; // serveur injoignable : on passe par l'écran de connexion
      }
    }
    if (!mounted) return;
    setState(() {
      _server = server;
      _themeMode = themeMode;
      _api = api;
      _user = user;
      _restoring = false;
    });
  }

  Future<void> _signIn(String server, AreaApi api, User user) async {
    await widget.store.saveServer(server);
    await widget.store.saveToken(api.token!);
    setState(() {
      _server = server;
      _api = api;
      _user = user;
    });
  }

  Future<void> _signOut() async {
    final api = _api;
    if (api == null) return; // déjà déconnecté (plusieurs écrans peuvent recevoir un 401 en même temps)
    setState(() {
      _api = null;
      _user = null;
    });
    _navigator.currentState?.popUntil((route) => route.isFirst);
    await widget.store.clearToken();
    try {
      await api.logout(); // révoque le jeton côté serveur
    } on ApiException {
      // déjà expiré ou serveur injoignable : le jeton est de toute façon effacé du téléphone
    }
  }

  void _changeLanguage(Locale locale) {
    // setState() dit à Flutter « l'état a changé, redessine » : toute l'app passe dans la nouvelle langue.
    setState(() => _locale = locale);
  }

  void _changeTheme(ThemeMode mode) {
    setState(() => _themeMode = mode);
    widget.store.saveTheme(mode);
  }

  @override
  Widget build(BuildContext context) {
    return AppScope(
      createApi: widget.createApi,
      api: _api,
      user: _user,
      server: _server,
      signIn: _signIn,
      signOut: _signOut,
      changeLanguage: _changeLanguage,
      themeMode: _themeMode,
      changeTheme: _changeTheme,
      child: MaterialApp(
        title: 'AREA',
        navigatorKey: _navigator,
        theme: areaTheme(Brightness.light),
        darkTheme: areaTheme(Brightness.dark),
        themeMode: _themeMode,
        locale: _locale,
        supportedLocales: AppLocalizations.supportedLocales, // fr et en, lus dans lib/l10n
        localizationsDelegates: const [
          AppLocalizations.delegate, // nos textes
          GlobalMaterialLocalizations.delegate, // textes des widgets Material
          GlobalWidgetsLocalizations.delegate, // sens de lecture
          GlobalCupertinoLocalizations.delegate,
        ],
        home: _restoring
            ? const Scaffold(body: Center(child: CircularProgressIndicator()))
            : _api == null
                ? const LoginScreen()
                : const HomeScreen(),
      ),
    );
  }
}
