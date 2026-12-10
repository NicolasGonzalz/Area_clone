import 'package:flutter/material.dart';

import '../theme.dart';

/// Carte blanche à bord fin et coins arrondis, comme les cartes du web (services, workflows).
class AreaCard extends StatelessWidget {
  const AreaCard({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(16)});

  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(padding: padding, child: child),
      ),
    );
  }
}

/// Titre de page et sous-titre, comme l'en-tête des pages du web.
class PageHeader extends StatelessWidget {
  const PageHeader({super.key, required this.title, this.subtitle});

  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(header: true, child: Text(title, style: titleStyle(context))),
        if (subtitle != null) ...[
          const SizedBox(height: 4),
          Text(subtitle!, style: TextStyle(fontSize: 16, color: context.colors.textMuted)),
        ],
      ],
    );
  }
}

/// Pastille de statut, comme les badges du tableau du web (« Réussie · 17:48 », « En pause »).
class StatusBadge extends StatelessWidget {
  const StatusBadge.success(this.text, {super.key}) : _kind = 0;
  const StatusBadge.failed(this.text, {super.key}) : _kind = 1;
  const StatusBadge.neutral(this.text, {super.key}) : _kind = 2;

  final String text;
  final int _kind;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final (Color background, Color foreground) = switch (_kind) {
      0 => (colors.successSoft, colors.success),
      1 => (colors.errorSoft, colors.error),
      _ => (colors.background, colors.textMuted),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(radiusSm)),
      child: Text(
        text,
        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: foreground),
      ),
    );
  }
}
