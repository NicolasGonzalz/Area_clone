import 'dart:async';

import 'package:http/http.dart' as http;

/// Les résultats possibles de la vérification de l'adresse du serveur.
enum ServerStatus { unknown, checking, reachable, invalidAddress, unreachable }

/// Résultat complet : le statut, et la raison quand le serveur est injoignable.
class ServerCheckResult {
  const ServerCheckResult(this.status, [this.reason = '']);

  final ServerStatus status;
  final String reason;
}

/// L'adresse doit être une URL http(s) complète, sans chemin (ex. http://10.0.2.2:8080).
bool isValidServerAddress(String address) {
  return RegExp(r'^https?://[^\s/]+(:\d{1,5})?/?$').hasMatch(address.trim());
}

/// Appelle GET {serveur}/health, la route publique du contrat openapi.yaml.
/// `await` attend la réponse sans bloquer l'écran ; le délai est borné à 3 secondes.
Future<ServerCheckResult> checkServer(String address) async {
  if (!isValidServerAddress(address)) {
    return const ServerCheckResult(ServerStatus.invalidAddress);
  }
  final base = address.trim().replaceAll(RegExp(r'/$'), '');
  try {
    final response = await http
        .get(Uri.parse('$base/health'))
        .timeout(const Duration(seconds: 3));
    if (response.statusCode == 200) {
      return const ServerCheckResult(ServerStatus.reachable);
    }
    return ServerCheckResult(ServerStatus.unreachable, 'HTTP ${response.statusCode}');
  } catch (error) {
    return ServerCheckResult(ServerStatus.unreachable, _shortReason(error));
  }
}

/// Raison courte et lisible, au lieu du message complet de l'exception.
String _shortReason(Object error) {
  final message = error.toString();
  if (error is TimeoutException) return 'timeout (3 s)';
  // L'adresse est en HTTP hors des adresses autorisées (network_security_config.xml).
  if (message.contains('Cleartext')) return 'HTTP not allowed, use HTTPS';
  if (message.contains('Connection refused')) return 'connection refused';
  if (message.contains('Failed host lookup')) return 'unknown host';
  return 'network error';
}
