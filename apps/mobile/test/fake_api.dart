import 'package:area_mobile/data/api.dart';
import 'package:area_mobile/data/google_login.dart';
import 'package:area_mobile/data/models.dart';

/// Faux serveur en mémoire, pour les tests uniquement : il n'est pas inclus dans l'application.
/// Les données passent par les mêmes `fromJson` que les vraies réponses du serveur.
class FakeAreaApi extends AreaApi {
  FakeAreaApi({this.delay = Duration.zero, Set<String> revokedServices = const {}}) {
    for (final connection in _connections) {
      if (revokedServices.contains(connection['service'])) connection['status'] = 'revoked';
    }
  }

  /// Délai simulé du réseau, pour tester les états de chargement.
  final Duration delay;

  static const _password = 'motdepasse-demo'; // 12 caractères minimum, comme le vrai serveur

  User? _user;

  // La Météo utilise la clé du serveur. Discord est connecté, GitHub pas encore.
  final _connections = [
    {
      'service': 'discord',
      'status': 'active',
      'scopes': ['bot'],
      'created_at': '2026-12-10T09:07:00Z',
    },
  ];

  final _workflows = [
    _workflow('1', 'Météo du salon sur demande', true, 'discord', 'new_message'),
    _workflow('2', 'Alerte pluie sur Discord', true, 'weather', 'rain_tomorrow'),
    _workflow('3', 'Canicule sur Discord', false, 'weather', 'temp_above'),
    _workflow('4', 'Résumé du salon projet', false, 'discord', 'new_message'),
  ];

  static Map<String, Object?> _workflow(String n, String name, bool enabled, String service, String type) => {
    'id': '10000000-0000-4000-8000-00000000000$n',
    'name': name,
    'enabled': enabled,
    'created_at': '2026-12-11T10:00:00Z',
    'trigger': {'service': service, 'type': type},
  };

  // Chaque run garde ses étapes : la liste n'en montre que l'en-tête, le détail montre tout.
  static final _runs = <Map<String, Object?>>[
    {
      'id': '20000000-0000-4000-8000-000000000001',
      'workflow_id': '10000000-0000-4000-8000-000000000001',
      'status': 'success',
      'started_at': '2026-12-12T17:48:00Z',
      'finished_at': '2026-12-12T17:48:02Z',
      'steps': [
        _step('trigger', 'discord', 'new_message'),
        _step('node_1', 'weather', 'get_weather'),
        _step('node_2', 'discord', 'send_message'),
      ],
    },
    {
      'id': '20000000-0000-4000-8000-000000000002',
      'workflow_id': '10000000-0000-4000-8000-000000000001',
      'status': 'failed',
      'started_at': '2026-12-12T09:12:00Z',
      'finished_at': '2026-12-12T09:12:10Z',
      'steps': [
        _step('trigger', 'discord', 'new_message'),
        _step('node_1', 'weather', 'get_weather', error: 'OpenWeather ne répond pas (délai dépassé)'),
      ],
    },
    {
      'id': '20000000-0000-4000-8000-000000000003',
      'workflow_id': '10000000-0000-4000-8000-000000000002',
      'status': 'success',
      'started_at': '2026-12-12T07:00:00Z',
      'finished_at': '2026-12-12T07:00:01Z',
      'steps': [_step('trigger', 'weather', 'rain_tomorrow'), _step('node_1', 'discord', 'send_message')],
    },
    {
      'id': '20000000-0000-4000-8000-000000000004',
      'workflow_id': '10000000-0000-4000-8000-000000000002',
      'status': 'failed',
      'started_at': '2026-12-11T07:00:00Z',
      'finished_at': '2026-12-11T07:00:02Z',
      'steps': [
        _step('trigger', 'weather', 'rain_tomorrow'),
        _step('node_1', 'discord', 'send_message', error: 'Discord a refusé le message : salon introuvable'),
      ],
    },
  ];

  static Map<String, Object?> _step(String key, String service, String type, {String? error}) => {
    'node_key': key,
    'service': service,
    'type': type,
    'status': error == null ? 'success' : 'failed',
    'input': null,
    'output': null,
    'error': error,
  };

  static Map<String, Object?> _text(String fr, String en) => {'fr': fr, 'en': en};

  static Map<String, Object?> _node(String type, String fr, String en) => {
    'type': type,
    'name': _text(fr, en),
    'description': _text(fr, en),
    'params': {},
    'outputs': [],
  };

  // Même catalogue que le serveur (apps/server/src/services : weather.ts, discord.ts, github.ts).
  static final _catalog = [
    {
      'id': 'weather',
      'name': _text('Météo', 'Weather'),
      'auth': 'api_key',
      'actions': [
        _node('rain_tomorrow', 'Pluie prévue demain', 'Rain forecast for tomorrow'),
        _node('temp_above', "Température au-dessus d'un seuil", 'Temperature above a threshold'),
      ],
      'reactions': [_node('get_weather', 'Obtenir la météo', 'Get the weather')],
    },
    {
      'id': 'discord',
      'name': _text('Discord', 'Discord'),
      'auth': 'oauth2',
      'actions': [_node('new_message', 'Nouveau message dans un salon', 'New message in a channel')],
      'reactions': [_node('send_message', 'Envoyer un message', 'Send a message')],
    },
    {
      'id': 'github',
      'name': _text('GitHub', 'GitHub'),
      'auth': 'oauth2',
      'actions': [_node('new_issue', 'Nouvelle issue', 'New issue'), _node('new_push', 'Nouveau push', 'New push')],
      'reactions': [_node('create_issue', 'Créer une issue', 'Create an issue')],
    },
  ];

  Future<void> _wait() => Future.delayed(delay);

  void _requireSession() {
    if (token == null) throw const ApiException(401, 'unauthorized');
  }

  @override
  Future<Session> login(String email, String password) async {
    await _wait();
    // Comme la limite du serveur (10 essais par minute) : cette adresse simule un client déjà bloqué.
    if (email == 'bloque@example.com') throw const ApiException(429, 'too_many_requests', retryAfter: 90);
    if (password != _password) throw const ApiException(401, 'invalid_credentials');
    _user = User(
      id: '00000000-0000-4000-8000-000000000001',
      email: email,
      emailVerified: true,
      createdAt: DateTime(2026, 11, 20),
    );
    return Session(token: 'fake-token', expiresAt: DateTime.now().add(const Duration(days: 30)));
  }

  @override
  Future<User> register(String email, String password) async {
    await _wait();
    if (email == 'pris@example.com') throw const ApiException(409, 'email_taken');
    return User(
      id: '00000000-0000-4000-8000-000000000002',
      email: email,
      emailVerified: false,
      createdAt: DateTime.now(),
    );
  }

  @override
  Future<User> me() async {
    await _wait();
    _requireSession();
    return _user ??
        User(
          id: '00000000-0000-4000-8000-000000000001',
          email: 'demo@area.dev',
          emailVerified: true,
          createdAt: DateTime(2026, 11, 20),
        );
  }

  /// Code que la fausse page Google renvoie, lié au défi PKCE reçu (comme le vrai serveur).
  String? _oidcChallenge;

  @override
  Future<String> googleAuthorizeUrl({
    required String codeChallenge,
    required String state,
    bool acceptedTerms = false,
  }) async {
    await _wait();
    _oidcChallenge = codeChallenge;
    return 'https://accounts.google.test/auth?state=$state';
  }

  @override
  Future<Session> exchangeOidcCode(String code, String codeVerifier) async {
    await _wait();
    // Le serveur recalcule l'empreinte du secret : sans le bon code_verifier, le code ne sert à rien.
    if (code != 'code-google' || GoogleLogin.codeChallenge(codeVerifier) != _oidcChallenge) {
      throw const ApiException(422, 'exchange_failed');
    }
    return Session(token: 'fake-token', expiresAt: DateTime.now().add(const Duration(days: 30)));
  }

  @override
  Future<void> logout() async {
    await _wait();
    token = null;
  }

  @override
  Future<List<CatalogService>> catalog() async {
    await _wait();
    return _catalog.map(CatalogService.fromJson).toList();
  }

  @override
  Future<List<Connection>> connections() async {
    await _wait();
    _requireSession();
    return _connections.map(Connection.fromJson).toList();
  }

  @override
  Future<void> disconnect(String service) async {
    await _wait();
    _requireSession();
    _connections.removeWhere((c) => c['service'] == service);
  }

  @override
  Future<List<WorkflowSummary>> workflows() async {
    await _wait();
    _requireSession();
    return _workflows.map(WorkflowSummary.fromJson).toList();
  }

  @override
  Future<WorkflowSummary> setEnabled(String workflowId, bool enabled) async {
    await _wait();
    _requireSession();
    final workflow = _workflows.firstWhere(
      (w) => w['id'] == workflowId,
      orElse: () => throw const ApiException(404, 'not_found'),
    );
    // Comme le vrai serveur : impossible d'activer un workflow dont le service n'est plus connecté.
    final service = (workflow['trigger'] as Map)['service'];
    final revoked = _connections.any((c) => c['service'] == service && c['status'] == 'revoked');
    if (enabled && revoked) throw const ApiException(422, 'service_not_connected');
    workflow['enabled'] = enabled;
    return WorkflowSummary.fromJson(workflow);
  }

  @override
  Future<List<Run>> runs(String workflowId) async {
    await _wait();
    _requireSession();
    return _runs.where((r) => r['workflow_id'] == workflowId).map(Run.fromJson).toList();
  }

  @override
  Future<RunDetail> run(String runId) async {
    await _wait();
    _requireSession();
    final run = _runs.firstWhere((r) => r['id'] == runId, orElse: () => throw const ApiException(404, 'not_found'));
    return RunDetail.fromJson(run);
  }
}
