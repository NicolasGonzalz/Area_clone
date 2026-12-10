import 'package:flutter/material.dart';

import '../theme.dart';

/// Libellé affiché au-dessus d'un champ.
class FieldLabel extends StatelessWidget {
  const FieldLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      // ExcludeSemantics : le champ annonce déjà ce texte (hintText), on évite la double lecture.
      child: ExcludeSemantics(
        child: Text(
          text,
          style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: context.colors.text),
        ),
      ),
    );
  }
}

/// Message d'erreur dans un encadré rouge pâle, comme les alertes du web. Lu tout de suite par TalkBack.
class ErrorBanner extends StatelessWidget {
  const ErrorBanner(this.message, {super.key});

  final String message;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(color: colors.errorSoft, borderRadius: BorderRadius.circular(radiusMd)),
        child: Text(
          message,
          style: TextStyle(color: colors.error, fontWeight: FontWeight.w500),
        ),
      ),
    );
  }
}

/// Séparateur « ou » entre le formulaire et les fournisseurs de connexion.
class OrDivider extends StatelessWidget {
  const OrDivider(this.label, {super.key});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        const Expanded(child: Divider()),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Text(label, style: TextStyle(color: context.colors.textMuted)),
        ),
        const Expanded(child: Divider()),
      ],
    );
  }
}

/// Lien « Pas encore de compte ? Créer un compte » sous le formulaire, comme sur le web.
class AuthSwitchLink extends StatelessWidget {
  const AuthSwitchLink({super.key, required this.text, required this.link, required this.onPressed});

  final String text;
  final String link;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Wrap(
      alignment: WrapAlignment.center,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        Text(text, style: TextStyle(color: context.colors.textMuted)),
        TextButton(
          onPressed: onPressed,
          child: Text(
            link,
            style: const TextStyle(fontWeight: FontWeight.w700, decoration: TextDecoration.underline),
          ),
        ),
      ],
    );
  }
}
