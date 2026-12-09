import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../l10n/app_localizations.dart';

/// Sélecteur de langue FR / EN, comme sur le web.
class LanguageSwitch extends StatelessWidget {
  const LanguageSwitch({super.key});

  @override
  Widget build(BuildContext context) {
    final current = Localizations.localeOf(context).languageCode;
    final t = AppLocalizations.of(context)!;
    return Semantics(
      label: t.languageSwitch,
      child: SegmentedButton<String>(
        showSelectedIcon: false,
        segments: const [
          ButtonSegment(value: 'fr', label: Text('FR')),
          ButtonSegment(value: 'en', label: Text('EN')),
        ],
        selected: {current},
        onSelectionChanged: (choice) => AppScope.of(context).changeLanguage(Locale(choice.first)),
      ),
    );
  }
}

/// Sélecteur de thème Système / Clair / Sombre, comme dans les paramètres du web.
class ThemeSwitch extends StatelessWidget {
  const ThemeSwitch({super.key});

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!;
    final scope = AppScope.of(context);
    return Semantics(
      label: t.themeLabel,
      child: SegmentedButton<ThemeMode>(
        showSelectedIcon: false,
        segments: [
          ButtonSegment(value: ThemeMode.system, label: Text(t.themeSystem)),
          ButtonSegment(value: ThemeMode.light, label: Text(t.themeLight)),
          ButtonSegment(value: ThemeMode.dark, label: Text(t.themeDark)),
        ],
        selected: {scope.themeMode},
        onSelectionChanged: (choice) => scope.changeTheme(choice.first),
      ),
    );
  }
}
