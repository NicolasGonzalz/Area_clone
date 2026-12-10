import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../data/server_check.dart';
import '../data/session_store.dart';
import '../data/validation.dart';
import '../l10n/app_localizations.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/errors.dart';
import '../widgets/form.dart';
import '../widgets/switches.dart';
import 'register_screen.dart';

/// Écran de connexion (maquette « Mobile · Connexion »).
/// Connexion par email et mot de passe : POST /auth/token, puis GET /me pour vérifier le jeton.
/// Google (OIDC) et GitHub attendent les routes du serveur (#89, #90).
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  // Les contrôleurs gardent le texte tapé dans chaque champ.
  final _server = TextEditingController(text: SessionStore.defaultServer);
  final _email = TextEditingController();
  final _password = TextEditingController();

  ServerCheckResult _serverResult = const ServerCheckResult(ServerStatus.unknown);
  bool _submitted = false; // true après un appui sur « Se connecter » : on affiche alors les erreurs
  bool _passwordVisible = false;
  bool _signingIn = false; // désactive le bouton pendant la requête
  String? _loginError; // erreur renvoyée par le serveur, affichée sous le bouton
  bool _serverEdited = false; // l'utilisateur a modifié l'adresse : on ne l'écrase plus

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Adresse gardée sur le téléphone lors d'une utilisation précédente (lue au démarrage par AreaApp).
    if (!_serverEdited) _server.text = AppScope.of(context).server;
  }

  Future<void> _verifyServer() async {
    final address = _server.text.trim();
    await const SessionStore().saveServer(address);
    setState(() => _serverResult = const ServerCheckResult(ServerStatus.checking));
    final result = await checkServer(address);
    if (mounted) setState(() => _serverResult = result); // l'écran peut avoir été fermé entre-temps
  }

  void _notAvailable() {
    final t = AppLocalizations.of(context)!;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(t.notAvailable)));
  }

  Future<void> _login() async {
    setState(() {
      _submitted = true;
      _loginError = null;
    });
    if (_emailError(AppLocalizations.of(context)!) != null || _password.text.isEmpty) return;

    final t = AppLocalizations.of(context)!;
    final scope = AppScope.of(context);
    final server = _server.text.trim();
    if (!isValidServerAddress(server)) {
      setState(() => _serverResult = const ServerCheckResult(ServerStatus.invalidAddress));
      return;
    }

    setState(() => _signingIn = true);
    final api = scope.createApi(server);
    try {
      final session = await api.login(_email.text.trim(), _password.text);
      api.token = session.token;
      final user = await api.me(); // vérifie que le jeton marche avant de l'enregistrer
      await scope.signIn(server, api, user); // AreaApp remplace cet écran par l'accueil
    } catch (error) {
      if (mounted) setState(() => _loginError = errorMessage(t, error));
    } finally {
      if (mounted) setState(() => _signingIn = false);
    }
  }

  void _openRegister() {
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => RegisterScreen(server: _server.text.trim())));
  }

  /// Message d'erreur du champ email, null s'il est correct. Les erreurs ne s'affichent qu'après un essai.
  String? _emailError(AppLocalizations t) {
    final email = _email.text.trim();
    if (email.isEmpty) return t.fieldRequired;
    if (!isValidEmail(email)) return t.invalidEmail;
    return null;
  }

  @override
  void dispose() {
    // Libère les contrôleurs quand l'écran disparaît.
    _server.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!; // les textes dans la langue courante
    final colors = context.colors;
    final emailError = _submitted ? _emailError(t) : null;
    final passwordError = _submitted && _password.text.isEmpty;

    return Scaffold(
      // SafeArea : rien ne passe sous la barre d'état ni sous la barre de navigation.
      body: SafeArea(
        // Défilement : l'écran reste utilisable sur petit téléphone et quand le clavier est ouvert.
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // En-tête comme le web : logo à gauche, langue à droite.
              const Row(children: [AreaLogo(), Spacer(), LanguageSwitch()]),
              const SizedBox(height: 48),
              Semantics(header: true, child: Text(t.loginTitle, style: titleStyle(context))),
              const SizedBox(height: 12),
              Text(t.loginSubtitle, style: TextStyle(fontSize: 18, color: colors.textMuted)),
              const SizedBox(height: 32),

              // --- Adresse du serveur (propre au mobile : le sujet demande qu'elle soit réglable) ---
              FieldLabel(t.serverLabel),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _server,
                      keyboardType: TextInputType.url,
                      autocorrect: false,
                      onChanged: (_) => setState(() {
                        _serverEdited = true;
                        _serverResult = const ServerCheckResult(ServerStatus.unknown);
                      }),
                      decoration: InputDecoration(
                        hintText: t.serverLabel, // lu par TalkBack quand le champ est vide
                        errorText: _serverHasError ? '' : null, // bordure rouge, le message est en dessous
                        errorStyle: const TextStyle(height: 0, fontSize: 0),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: fieldHeight,
                    height: fieldHeight,
                    child: OutlinedButton(
                      onPressed: _serverResult.status == ServerStatus.checking ? null : _verifyServer,
                      style: OutlinedButton.styleFrom(
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(fieldHeight, fieldHeight),
                      ),
                      child: _serverResult.status == ServerStatus.checking
                          ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                          : Icon(Icons.check, color: colors.success, semanticLabel: t.serverCheck),
                    ),
                  ),
                ],
              ),
              _ServerStatusText(result: _serverResult),
              const SizedBox(height: 24),

              // --- Identifiants ---
              FieldLabel(t.emailLabel),
              TextField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
                autocorrect: false,
                textInputAction: TextInputAction.next,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(hintText: t.emailLabel, errorText: emailError),
              ),
              const SizedBox(height: 24),
              FieldLabel(t.passwordLabel),
              TextField(
                controller: _password,
                obscureText: !_passwordVisible, // affiche des points à la place des caractères
                autofillHints: const [AutofillHints.password],
                autocorrect: false,
                enableSuggestions: false,
                textInputAction: TextInputAction.done,
                onChanged: (_) => setState(() {}),
                onSubmitted: (_) => _login(),
                decoration: InputDecoration(
                  hintText: t.passwordLabel,
                  errorText: passwordError ? t.fieldRequired : null,
                  suffixIcon: IconButton(
                    tooltip: _passwordVisible ? t.hidePassword : t.showPassword,
                    icon: Icon(_passwordVisible ? Icons.visibility_off : Icons.visibility),
                    onPressed: () => setState(() => _passwordVisible = !_passwordVisible),
                  ),
                ),
              ),
              const SizedBox(height: 24),
              if (_loginError != null) ...[ErrorBanner(_loginError!), const SizedBox(height: 24)],
              FilledButton(
                onPressed: _signingIn ? null : _login,
                child: _signingIn
                    ? SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.5,
                          color: colors.textInverse,
                          semanticsLabel: t.loading,
                        ),
                      )
                    : Text(t.loginButton),
              ),
              const SizedBox(height: 24),
              OrDivider(t.or),
              const SizedBox(height: 24),
              OutlinedButton.icon(
                onPressed: _notAvailable,
                icon: const ProviderIcon(Provider.google),
                label: Text(t.oidcGoogle),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: _notAvailable,
                icon: const ProviderIcon(Provider.github),
                label: Text(t.oauthGithub),
              ),
              const SizedBox(height: 32),
              AuthSwitchLink(text: t.noAccount, link: t.createAccount, onPressed: _openRegister),
            ],
          ),
        ),
      ),
    );
  }

  bool get _serverHasError =>
      _serverResult.status == ServerStatus.invalidAddress || _serverResult.status == ServerStatus.unreachable;
}

/// Résultat de la vérification du serveur, sous le champ.
class _ServerStatusText extends StatelessWidget {
  const _ServerStatusText({required this.result});

  final ServerCheckResult result;

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!;
    final colors = context.colors;
    final (String text, Color color) = switch (result.status) {
      ServerStatus.unknown => ('', colors.textMuted),
      ServerStatus.checking => (t.serverChecking, colors.textMuted),
      ServerStatus.reachable => (t.serverOk, colors.success),
      ServerStatus.invalidAddress => (t.serverInvalid, colors.error),
      ServerStatus.unreachable => (t.serverError(result.reason), colors.error),
    };
    if (text.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      // liveRegion : TalkBack annonce le résultat sans que l'utilisateur ait à le chercher.
      child: Semantics(
        liveRegion: true,
        child: Text(text, style: TextStyle(color: color, fontSize: 14)),
      ),
    );
  }
}
