import 'api.dart';
import 'models.dart';

/// Faux serveur en mémoire, pour avancer avant que le back ait les routes /workflows, /runs et /connections,
/// et pour les tests. Les données passent par les mêmes `fromJson` que les vraies réponses.
/// Lancer l'application avec : flutter run --dart-define=FAKE_API=true
class FakeAreaApi extends AreaApi {
  FakeAreaApi({this.delay = const Duration(milliseconds: 300)});

  /// Délai simulé du réseau, pour voir les états de chargement.
  final Duration delay;

  static const _password = 'motdepasse-demo'; // 12 caractères minimum, comme le vrai serveur

  User? _user;

  final _connections = [
    {
      'service': 'github',
      'status': 'active',
      'scopes': ['repo'],
      'created_at': '2026-11-20T09:05:00Z',
    },
    {
      'service': 'gmail',
      'status': 'active',
      'scopes': ['gmail.send'],
      'created_at': '2026-11-20T09:06:00Z',
    },
    {
      'service': 'discord',
      'status': 'active',
      'scopes': ['bot'],
      'created_at': '2026-11-20T09:07:00Z',
    },
    {
      'service': 'spotify',
      'status': 'revoked',
      'scopes': ['user-library-read'],
      'created_at': '2026-11-20T09:08:00Z',
    },
  ];

  final _workflows = [
    _workflow('1', 'Nouvelle issue sur Discord', true, 'github', 'new_issue'),
    _workflow('2', 'Mails du prof sur Discord', true, 'gmail', 'new_mail'),
    _workflow('3', 'Rappel parapluie', false, 'weather', 'weather_condition'),
    _workflow('4', 'Titres likés dans une playlist', false, 'spotify', 'track_liked'),
  ];

  static Map<String, Object?> _workflow(String n, String name, bool enabled, String service, String type) => {
    'id': '10000000-0000-4000-8000-00000000000$n',
    'name': name,
    'enabled': enabled,
    'created_at': '2026-11-21T10:00:00Z',
    'trigger': {'service': service, 'type': type},
  };

  // Chaque run garde ses étapes : la liste n'en montre que l'en-tête, le détail montre tout.
  static final _runs = <Map<String, Object?>>[
    {
      'id': '20000000-0000-4000-8000-000000000001',
      'workflow_id': '10000000-0000-4000-8000-000000000001',
      'status': 'success',
      'started_at': '2026-12-07T17:48:00Z',
      'finished_at': '2026-12-07T17:48:03Z',
      'steps': [
        _step('trigger', 'github', 'new_issue'),
        _step('node_1', 'discord', 'send_message'),
        _step('node_2', 'gmail', 'send_mail'),
        _step('node_3', 'google_calendar', 'create_event'),
        _step('node_4', 'github', 'create_issue'),
      ],
    },
    {
      'id': '20000000-0000-4000-8000-000000000004',
      'workflow_id': '10000000-0000-4000-8000-000000000001',
      'status': 'failed',
      'started_at': '2026-12-06T09:12:00Z',
      'finished_at': '2026-12-06T09:12:02Z',
      'steps': [
        _step('trigger', 'github', 'new_issue'),
        _step('node_1', 'discord', 'send_message', error: 'Discord a refusé le message (salon introuvable)'),
      ],
    },
    {
      'id': '20000000-0000-4000-8000-000000000002',
      'workflow_id': '10000000-0000-4000-8000-000000000002',
      'status': 'success',
      'started_at': '2026-12-07T16:50:00Z',
      'finished_at': '2026-12-07T16:50:01Z',
      'steps': [_step('trigger', 'gmail', 'new_mail'), _step('node_1', 'discord', 'send_message')],
    },
    {
      'id': '20000000-0000-4000-8000-000000000003',
      'workflow_id': '10000000-0000-4000-8000-000000000003',
      'status': 'failed',
      'started_at': '2026-12-07T08:00:00Z',
      'finished_at': '2026-12-07T08:00:02Z',
      'steps': [
        _step('trigger', 'weather', 'weather_condition'),
        _step('node_1', 'gmail', 'send_mail', error: 'Accès Gmail expiré : reconnecte le service'),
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

  // Services, Actions et REActions de doc/product-scope.md.
  static final _catalog = [
    {
      'id': 'github',
      'name': _text('GitHub', 'GitHub'),
      'auth': 'oauth2',
      'actions': [_node('new_issue', 'Nouvelle issue', 'New issue'), _node('new_push', 'Nouveau push', 'New push')],
      'reactions': [_node('create_issue', 'Créer une issue', 'Create an issue')],
    },
    {
      'id': 'gmail',
      'name': _text('Gmail', 'Gmail'),
      'auth': 'oauth2',
      'actions': [_node('new_mail', 'Nouveau mail', 'New email')],
      'reactions': [_node('send_mail', 'Envoyer un mail', 'Send an email')],
    },
    {
      'id': 'discord',
      'name': _text('Discord', 'Discord'),
      'auth': 'oauth2',
      'actions': [_node('new_message', 'Nouveau message', 'New message')],
      'reactions': [_node('send_message', 'Envoyer un message', 'Send a message')],
    },
    {
      'id': 'google_calendar',
      'name': _text('Google Agenda', 'Google Calendar'),
      'auth': 'oauth2',
      'actions': [_node('event_starting_soon', 'Événement bientôt', 'Event starting soon')],
      'reactions': [_node('create_event', 'Créer un événement', 'Create an event')],
    },
    {
      'id': 'spotify',
      'name': _text('Spotify', 'Spotify'),
      'auth': 'oauth2',
      'actions': [_node('track_liked', 'Titre liké', 'Liked track')],
      'reactions': [_node('add_to_playlist', 'Ajouter à une playlist', 'Add to a playlist')],
    },
    {
      'id': 'weather',
      'name': _text('Météo', 'Weather'),
      'auth': 'api_key',
      'actions': [_node('weather_condition', 'Condition météo', 'Weather condition')],
      'reactions': [_node('get_weather', 'Lire la météo', 'Get the weather')],
    },
  ];

  Future<void> _wait() => Future.delayed(delay);

  void _requireSession() {
    if (token == null) throw const ApiException(401, 'unauthorized');
  }

  @override
  Future<Session> login(String email, String password) async {
    await _wait();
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
