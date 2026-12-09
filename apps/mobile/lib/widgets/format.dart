import 'package:flutter/material.dart';

/// Date et heure courtes dans la langue de l'application (ex. « 07/12/2026 17:48 »).
String formatDateTime(BuildContext context, DateTime date) {
  final l = MaterialLocalizations.of(context);
  return '${l.formatShortDate(date)} ${l.formatTimeOfDay(TimeOfDay.fromDateTime(date), alwaysUse24HourFormat: true)}';
}
