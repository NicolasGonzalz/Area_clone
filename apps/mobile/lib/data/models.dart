// Données reçues du serveur, une classe par schéma de apps/server/openapi.yaml.
// Les dates arrivent en UTC (ISO 8601) et sont converties à l'heure du téléphone.

DateTime _date(Object? value) => DateTime.parse(value as String).toLocal();
DateTime? _optionalDate(Object? value) => value == null ? null : _date(value);

/// Texte traduit par le serveur (schéma LocalizedText).
class LocalizedText {
  const LocalizedText({required this.fr, required this.en});

  factory LocalizedText.fromJson(Map<String, dynamic> json) =>
      LocalizedText(fr: json['fr'] as String, en: json['en'] as String);

  final String fr;
  final String en;

  String of(String languageCode) => languageCode == 'fr' ? fr : en;
}

/// Jeton de session renvoyé par POST /auth/token (schéma Session).
class Session {
  const Session({required this.token, required this.expiresAt});

  factory Session.fromJson(Map<String, dynamic> json) =>
      Session(token: json['token'] as String, expiresAt: _date(json['expires_at']));

  final String token;
  final DateTime expiresAt;
}

/// Utilisateur connecté (schéma User).
class User {
  const User({required this.id, required this.email, required this.emailVerified, required this.createdAt});

  factory User.fromJson(Map<String, dynamic> json) => User(
    id: json['id'] as String,
    email: json['email'] as String,
    emailVerified: json['email_verified'] as bool,
    createdAt: _date(json['created_at']),
  );

  final String id;
  final String email;
  final bool emailVerified;
  final DateTime createdAt;
}

/// Action ou REAction déclarée par un service (schéma CatalogNode, sans `params` ni `outputs` :
/// ils ne servent qu'au builder, qui est sur le web).
class CatalogNode {
  const CatalogNode({required this.type, required this.name, required this.description});

  factory CatalogNode.fromJson(Map<String, dynamic> json) => CatalogNode(
    type: json['type'] as String,
    name: LocalizedText.fromJson(json['name'] as Map<String, dynamic>),
    description: LocalizedText.fromJson(json['description'] as Map<String, dynamic>),
  );

  final String type;
  final LocalizedText name;
  final LocalizedText description;
}

/// Service du catalogue GET /about.json (schéma CatalogService).
class CatalogService {
  const CatalogService({
    required this.id,
    required this.name,
    required this.usesOAuth,
    required this.actions,
    required this.reactions,
  });

  factory CatalogService.fromJson(Map<String, dynamic> json) => CatalogService(
    id: json['id'] as String,
    name: LocalizedText.fromJson(json['name'] as Map<String, dynamic>),
    usesOAuth: json['auth'] == 'oauth2',
    actions: _nodes(json['actions']),
    reactions: _nodes(json['reactions']),
  );

  static List<CatalogNode> _nodes(Object? list) =>
      (list as List).map((node) => CatalogNode.fromJson(node as Map<String, dynamic>)).toList();

  final String id;
  final LocalizedText name;

  /// `true` : l'utilisateur doit connecter son compte (OAuth2). `false` : clé du serveur, rien à connecter.
  final bool usesOAuth;
  final List<CatalogNode> actions;
  final List<CatalogNode> reactions;
}

/// Service connecté par l'utilisateur (schéma Connection).
class Connection {
  const Connection({required this.service, required this.active});

  factory Connection.fromJson(Map<String, dynamic> json) =>
      Connection(service: json['service'] as String, active: json['status'] == 'active');

  final String service;

  /// `false` : l'accès a été révoqué chez le service, il faut le reconnecter.
  final bool active;
}

/// Workflow tel qu'affiché dans la liste (schéma WorkflowSummary).
class WorkflowSummary {
  const WorkflowSummary({
    required this.id,
    required this.name,
    required this.enabled,
    required this.triggerService,
    required this.triggerType,
  });

  factory WorkflowSummary.fromJson(Map<String, dynamic> json) {
    final trigger = json['trigger'] as Map<String, dynamic>;
    return WorkflowSummary(
      id: json['id'] as String,
      name: json['name'] as String,
      enabled: json['enabled'] as bool,
      triggerService: trigger['service'] as String,
      triggerType: trigger['type'] as String,
    );
  }

  final String id;
  final String name;
  final bool enabled;
  final String triggerService;
  final String triggerType;
}

enum RunStatus { running, success, failed }

RunStatus _runStatus(Object? value) => RunStatus.values.byName(value as String);

/// Une exécution d'un workflow (schéma Run).
class Run {
  const Run({required this.id, required this.status, required this.startedAt, this.finishedAt});

  factory Run.fromJson(Map<String, dynamic> json) => Run(
    id: json['id'] as String,
    status: _runStatus(json['status']),
    startedAt: _date(json['started_at']),
    finishedAt: _optionalDate(json['finished_at']),
  );

  final String id;
  final RunStatus status;
  final DateTime startedAt;
  final DateTime? finishedAt;
}

/// Une étape d'une exécution (schéma RunStep). `service` et `type` sont null pour la condition.
class RunStep {
  const RunStep({required this.nodeKey, this.service, this.type, required this.success, this.error});

  factory RunStep.fromJson(Map<String, dynamic> json) => RunStep(
    nodeKey: json['node_key'] as String,
    service: json['service'] as String?,
    type: json['type'] as String?,
    success: json['status'] == 'success',
    error: json['error'] as String?,
  );

  final String nodeKey;
  final String? service;
  final String? type;
  final bool success;
  final String? error;
}

/// Une exécution avec ses étapes (schéma RunDetail).
class RunDetail {
  const RunDetail({required this.run, required this.steps});

  factory RunDetail.fromJson(Map<String, dynamic> json) => RunDetail(
    run: Run.fromJson(json),
    steps: (json['steps'] as List).map((step) => RunStep.fromJson(step as Map<String, dynamic>)).toList(),
  );

  final Run run;
  final List<RunStep> steps;
}

/// « Discord · Nouveau message dans un salon » : les noms du catalogue, ou les identifiants s'ils n'y sont pas.
String nodeLabel(List<CatalogService> catalog, String service, String type, String language) {
  final found = catalog.where((s) => s.id == service).firstOrNull;
  final node = [...?found?.actions, ...?found?.reactions].where((n) => n.type == type).firstOrNull;
  return '${found?.name.of(language) ?? service} · ${node?.name.of(language) ?? type}';
}
