import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../data/api.dart';
import '../l10n/app_localizations.dart';

/// Message lisible pour une erreur du serveur. Les codes viennent du contrat (schéma Error).
String errorMessage(AppLocalizations t, Object error) {
  if (error is! ApiException) return t.errorUnknown;
  if (error.status == 429) {
    final seconds = error.retryAfter;
    if (seconds == null) return t.errorTooManyRequests;
    return seconds < 60 ? t.errorTooManyRequestsIn(seconds) : t.errorTooManyRequestsInMinutes((seconds / 60).ceil());
  }
  return switch (error.code) {
    'network' => t.errorNetwork,
    'invalid_credentials' => t.errorInvalidCredentials,
    'email_not_verified' => t.errorEmailNotVerified,
    'email_taken' => t.errorEmailTaken,
    'service_not_connected' => t.errorServiceNotConnected,
    'terms_not_accepted' => t.errorTermsNotAccepted,
    'access_denied' => t.errorGoogleCancelled,
    'invalid_state' || 'invalid_code' || 'exchange_failed' || 'provider_unreachable' => t.errorGoogleFailed,
    _ when error.status == 404 => t.errorNotFound,
    _ => t.errorUnknown,
  };
}

/// Affiche une erreur en bas de l'écran. Si la session a expiré, renvoie à la connexion.
void showError(BuildContext context, Object error) {
  if (error is ApiException && error.isUnauthorized) {
    AppScope.of(context).signOut();
    return;
  }
  final t = AppLocalizations.of(context)!;
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessage(t, error))));
}
