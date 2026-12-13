import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_web_auth_2/flutter_web_auth_2.dart';

import '../app_scope.dart';
import '../data/api.dart';
import '../data/google_login.dart';
import '../l10n/app_localizations.dart';
import 'brand.dart';
import 'errors.dart';

/// Bouton « Continuer avec Google » des écrans de connexion et d'inscription.
class GoogleButton extends StatefulWidget {
  const GoogleButton({super.key, required this.server, required this.onError, this.acceptedTerms});

  /// Adresse du serveur saisie sur l'écran.
  final String Function() server;

  /// Affiche le message d'erreur sur l'écran (null pour l'effacer).
  final void Function(String? message) onError;

  /// Inscription : case des conditions. Null sur la connexion (compte déjà existant).
  final bool Function()? acceptedTerms;

  @override
  State<GoogleButton> createState() => _GoogleButtonState();
}

class _GoogleButtonState extends State<GoogleButton> {
  bool _busy = false;

  Future<void> _signIn() async {
    final t = AppLocalizations.of(context)!;
    final scope = AppScope.of(context);
    final accepted = widget.acceptedTerms?.call() ?? false;
    if (widget.acceptedTerms != null && !accepted) return widget.onError(t.termsRequired);

    widget.onError(null);
    setState(() => _busy = true);
    final api = scope.createApi(widget.server());
    try {
      final login = GoogleLogin(api, (url) => FlutterWebAuth2.authenticate(url: url, callbackUrlScheme: 'area'));
      api.token = (await login.signIn(acceptedTerms: accepted)).token;
      await scope.signIn(widget.server(), api, await api.me()); // AreaApp affiche l'accueil
    } on PlatformException catch (error) {
      if (error.code != 'CANCELED') widget.onError(t.errorGoogleFailed); // fermer la page Google n'est pas une erreur
    } on ApiException catch (error) {
      // 404 sur /authorize : le serveur n'a pas de clés Google (GOOGLE_CLIENT_ID absent de son .env).
      widget.onError(error.status == 404 ? t.errorGoogleNotConfigured : errorMessage(t, error));
    } catch (error) {
      widget.onError(errorMessage(t, error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!;
    return OutlinedButton.icon(
      onPressed: _busy ? null : _signIn,
      icon: const ProviderIcon(Provider.google),
      label: Text(t.oidcGoogle),
    );
  }
}
