import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'models.dart';

/// Erreur renvoyée par le serveur (schéma Error) ou problème réseau.
class ApiException implements Exception {
  const ApiException(this.status, this.code, {this.retryAfter});

  /// Serveur injoignable, délai dépassé ou réponse illisible.
  const ApiException.network() : status = 0, code = 'network', retryAfter = null;

  /// Code HTTP, 0 pour un problème réseau.
  final int status;

  /// Code stable du contrat (`invalid_credentials`, `email_taken`…), traduit par l'application.
  final String code;

  /// Secondes à attendre avant de réessayer (en-tête `Retry-After` d'un 429), null sinon.
  final int? retryAfter;

  /// La session n'est plus valide : il faut se reconnecter.
  bool get isUnauthorized => status == 401;

  @override
  String toString() => 'ApiException($status, $code)';
}

/// Tout ce que l'application demande au serveur. Deux versions :
/// [HttpAreaApi] (le vrai serveur) et FakeAreaApi (faux serveur des tests, test/fake_api.dart).
abstract class AreaApi {
  /// Jeton de session envoyé en `Authorization: Bearer`. Null avant la connexion.
  String? token;

  Future<Session> login(String email, String password);
  Future<User> register(String email, String password);
  Future<User> me();

  /// Connexion Google, étape 1 : URL de la page Google. `client=mobile`, avec le défi PKCE de l'app.
  Future<String> googleAuthorizeUrl({required String codeChallenge, required String state, bool acceptedTerms = false});

  /// Connexion Google, étape 2 : échange le code reçu sur `area://auth/callback` contre une session.
  Future<Session> exchangeOidcCode(String code, String codeVerifier);
  Future<void> logout();

  Future<List<CatalogService>> catalog();
  Future<List<Connection>> connections();
  Future<void> disconnect(String service);

  Future<List<WorkflowSummary>> workflows();
  Future<WorkflowSummary> setEnabled(String workflowId, bool enabled);
  Future<List<Run>> runs(String workflowId);
  Future<RunDetail> run(String runId);
}

/// Appels HTTP vers le serveur AREA, routes et corps tels que décrits dans apps/server/openapi.yaml.
class HttpAreaApi extends AreaApi {
  HttpAreaApi(String baseUrl, {http.Client? client})
    : _base = baseUrl.trim().replaceAll(RegExp(r'/+$'), ''),
      _client = client ?? http.Client();

  final String _base;
  final http.Client _client;

  static const _timeout = Duration(seconds: 10);

  /// Envoie une requête et renvoie le JSON décodé (null pour une réponse vide, ex. 204).
  Future<Object?> _send(String method, String path, {Map<String, Object?>? body}) async {
    final request = http.Request(method, Uri.parse('$_base$path'));
    request.headers['Accept'] = 'application/json';
    if (token != null) request.headers['Authorization'] = 'Bearer $token';
    if (body != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(body);
    }

    final http.Response response;
    try {
      response = await http.Response.fromStream(await _client.send(request).timeout(_timeout));
    } on Exception {
      throw const ApiException.network(); // pas de réseau, adresse fausse, délai dépassé…
    }

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return response.body.isEmpty ? null : jsonDecode(response.body);
    }
    throw ApiException(
      response.statusCode,
      _errorCode(response.body),
      retryAfter: int.tryParse(response.headers['retry-after'] ?? ''), // posé par le serveur avec un 429
    );
  }

  /// Lit le champ `error` du schéma Error, `unknown` si le corps n'est pas au format attendu.
  static String _errorCode(String body) {
    try {
      final json = jsonDecode(body);
      if (json is Map && json['error'] is String) return json['error'] as String;
    } on FormatException {
      // corps vide ou pas du JSON
    }
    return 'unknown';
  }

  Future<Map<String, dynamic>> _object(String method, String path, {Map<String, Object?>? body}) async =>
      await _send(method, path, body: body) as Map<String, dynamic>;

  Future<List<Map<String, dynamic>>> _list(String path) async =>
      (await _send('GET', path) as List).cast<Map<String, dynamic>>();

  @override
  Future<Session> login(String email, String password) async =>
      Session.fromJson(await _object('POST', '/auth/token', body: {'email': email, 'password': password}));

  @override
  Future<User> register(String email, String password) async => User.fromJson(
    await _object('POST', '/auth/register', body: {'email': email, 'password': password, 'accepted_terms': true}),
  );

  @override
  Future<User> me() async => User.fromJson(await _object('GET', '/me'));

  @override
  Future<String> googleAuthorizeUrl({
    required String codeChallenge,
    required String state,
    bool acceptedTerms = false,
  }) async {
    final query = Uri(
      queryParameters: {
        'client': 'mobile',
        'code_challenge': codeChallenge,
        'client_state': state,
        if (acceptedTerms) 'accepted_terms': 'true',
      },
    ).query;
    return (await _object('GET', '/auth/oidc/google/authorize?$query'))['url'] as String;
  }

  @override
  Future<Session> exchangeOidcCode(String code, String codeVerifier) async => Session.fromJson(
    await _object('POST', '/auth/oidc/exchange', body: {'code': code, 'code_verifier': codeVerifier}),
  );

  @override
  Future<void> logout() => _send('POST', '/auth/logout');

  @override
  Future<List<CatalogService>> catalog() async {
    final json = await _object('GET', '/about.json');
    return (json['services'] as List).map((s) => CatalogService.fromJson(s as Map<String, dynamic>)).toList();
  }

  @override
  Future<List<Connection>> connections() async => (await _list('/connections')).map(Connection.fromJson).toList();

  @override
  Future<void> disconnect(String service) => _send('DELETE', '/connections/${Uri.encodeComponent(service)}');

  @override
  Future<List<WorkflowSummary>> workflows() async => (await _list('/workflows')).map(WorkflowSummary.fromJson).toList();

  @override
  Future<WorkflowSummary> setEnabled(String workflowId, bool enabled) async => WorkflowSummary.fromJson(
    await _object('POST', '/workflows/${Uri.encodeComponent(workflowId)}/${enabled ? 'enable' : 'disable'}'),
  );

  @override
  Future<List<Run>> runs(String workflowId) async =>
      (await _list('/workflows/${Uri.encodeComponent(workflowId)}/runs')).map(Run.fromJson).toList();

  @override
  Future<RunDetail> run(String runId) async =>
      RunDetail.fromJson(await _object('GET', '/runs/${Uri.encodeComponent(runId)}'));
}
