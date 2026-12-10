import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../l10n/app_localizations.dart';
import '../theme.dart';
import '../widgets/layout.dart';
import '../widgets/switches.dart';
import 'legal_screen.dart';

/// Paramètres, comme la page Paramètres du web : compte (GET /me), serveur, langue, thème,
/// documents légaux et déconnexion (POST /auth/logout).
class AccountScreen extends StatelessWidget {
  const AccountScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final t = AppLocalizations.of(context)!;
    final colors = context.colors;
    final user = scope.user;

    void openLegal(LegalDocument document) =>
        Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => LegalScreen(document: document)));

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 24, 16, 24),
      children: [
        PageHeader(title: t.tabAccount),
        const SizedBox(height: 24),
        _Section(
          children: [
            _Info(label: t.accountEmail, value: user?.email ?? ''),
            if (user != null)
              _Info(label: t.memberSince, value: MaterialLocalizations.of(context).formatFullDate(user.createdAt)),
            _Info(label: t.accountServer, value: scope.server),
          ],
        ),
        const SizedBox(height: 12),
        _Section(
          children: [
            _Setting(title: t.languageSwitch, child: const LanguageSwitch()),
            _Setting(title: t.themeLabel, help: t.themeHelp, child: const ThemeSwitch()),
          ],
        ),
        const SizedBox(height: 12),
        _Section(
          children: [
            _Setting(title: t.legalTitle, help: t.legalHelp),
            for (final (document, label) in [
              (LegalDocument.legalNotice, t.legalNotice),
              (LegalDocument.privacy, t.privacy),
              (LegalDocument.terms, t.terms),
            ])
              ListTile(
                contentPadding: EdgeInsets.zero,
                visualDensity: VisualDensity.compact,
                title: Text(label),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => openLegal(document),
              ),
          ],
        ),
        const SizedBox(height: 12),
        _Section(
          children: [
            _Setting(title: t.sessionLabel, help: t.sessionHelp),
            OutlinedButton.icon(
              onPressed: scope.signOut,
              icon: Icon(Icons.logout, color: colors.error),
              label: Text(t.logout, style: TextStyle(color: colors.error)),
            ),
          ],
        ),
      ],
    );
  }
}

/// Groupe de réglages dans une carte, comme les blocs de la page Paramètres du web.
class _Section extends StatelessWidget {
  const _Section({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return AreaCard(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (i, child) in children.indexed) ...[
            if (i > 0 && child is! ListTile) const SizedBox(height: 16),
            child,
          ],
        ],
      ),
    );
  }
}

/// Libellé et valeur (ex. « Adresse email » puis l'adresse).
class _Info extends StatelessWidget {
  const _Info({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: TextStyle(fontSize: 14, color: colors.textMuted)),
        Text(
          value,
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500, color: colors.text),
        ),
      ],
    );
  }
}

/// Titre d'un réglage, son aide éventuelle, puis le contrôle.
class _Setting extends StatelessWidget {
  const _Setting({required this.title, this.help, this.child});

  final String title;
  final String? help;
  final Widget? child;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(
          header: true,
          child: Text(
            title,
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: colors.text),
          ),
        ),
        if (help != null) Text(help!, style: TextStyle(fontSize: 14, color: colors.textMuted)),
        if (child != null) ...[const SizedBox(height: 8), child!],
      ],
    );
  }
}
