import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';

import 'api.dart';
import 'models.dart';

/// Connexion Google du mobile (doc/adr/0010-login-oidc-web-et-mobile.md). Le serveur mène l'OIDC avec Google ;
/// entre l'app et le serveur, PKCE protège le code renvoyé à l'app :
/// 1. l'app tire un secret `code_verifier` et n'envoie au serveur que son empreinte (`code_challenge`) ;
/// 2. la page Google s'ouvre dans le navigateur, puis le serveur renvoie vers `area://auth/callback?code=…&state=…` ;
/// 3. l'app échange le code avec le secret : un code intercepté par une autre app ne sert à rien sans lui.
class GoogleLogin {
  GoogleLogin(this.api, this.openBrowser);

  final AreaApi api;

  /// Ouvre l'URL dans le navigateur et rend l'adresse `area://…` de retour.
  final Future<String> Function(String url) openBrowser;

  Future<Session> signIn({bool acceptedTerms = false}) async {
    final verifier = randomToken(64);
    final state = randomToken(32); // vérifié au retour : refuse une réponse qui ne vient pas de cette demande
    final url = await api.googleAuthorizeUrl(
      codeChallenge: codeChallenge(verifier),
      state: state,
      acceptedTerms: acceptedTerms,
    );
    final callback = Uri.parse(await openBrowser(url)).queryParameters;
    final error = callback['error'];
    if (error != null) throw ApiException(400, error); // refusé par l'utilisateur, compte existant, etc.
    final code = callback['code'];
    if (callback['state'] != state || code == null) throw const ApiException(400, 'invalid_state');
    return api.exchangeOidcCode(code, verifier);
  }

  /// `BASE64URL(SHA-256(verifier))` sans `=` (RFC 7636) : 43 caractères.
  static String codeChallenge(String verifier) =>
      base64Url.encode(sha256.convert(ascii.encode(verifier)).bytes).replaceAll('=', '');

  /// Chaîne aléatoire tirée par le générateur sécurisé du système, avec les caractères permis par PKCE.
  static String randomToken(int length) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    final random = Random.secure();
    return List.generate(length, (_) => chars[random.nextInt(chars.length)]).join();
  }
}
