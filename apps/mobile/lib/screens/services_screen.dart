import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../data/models.dart';
import '../l10n/app_localizations.dart';
import '../theme.dart';
import '../widgets/errors.dart';
import '../widgets/layout.dart';
import '../widgets/load_view.dart';

/// Services proposés par le serveur et état de connexion de chacun, en cartes comme la page Services du web.
/// Routes : GET /about.json (catalogue), GET /connections, DELETE /connections/{service}.
/// Connecter un service depuis le mobile attend une route adaptée côté serveur :
/// /connections/{service}/authorize est réservé au web pour l'instant (cookie lié au navigateur).
class ServicesScreen extends StatelessWidget {
  const ServicesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final api = AppScope.of(context).api!;
    final t = AppLocalizations.of(context)!;

    return LoadView<(List<CatalogService>, List<Connection>)>(
      load: () async {
        final (catalog, connections) = await (api.catalog(), api.connections()).wait;
        return (catalog, connections);
      },
      builder: (context, data, reload) {
        final (catalog, connections) = data;
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 24, 16, 24),
          children: [
            PageHeader(title: t.tabServices, subtitle: t.servicesIntro),
            const SizedBox(height: 24),
            for (final service in catalog) ...[
              _ServiceCard(
                service: service,
                connection: connections.where((c) => c.service == service.id).firstOrNull,
                onChanged: reload,
              ),
              const SizedBox(height: 12),
            ],
          ],
        );
      },
    );
  }
}

class _ServiceCard extends StatefulWidget {
  const _ServiceCard({required this.service, required this.connection, required this.onChanged});

  final CatalogService service;
  final Connection? connection;
  final Future<void> Function() onChanged;

  @override
  State<_ServiceCard> createState() => _ServiceCardState();
}

class _ServiceCardState extends State<_ServiceCard> {
  bool _expanded = false; // liste des Actions et REActions affichée
  bool _busy = false;

  Future<void> _disconnect(String name) async {
    final t = AppLocalizations.of(context)!;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(t.disconnectTitle(name)),
        content: Text(t.disconnectBody),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(t.cancel)),
          TextButton(onPressed: () => Navigator.pop(context, true), child: Text(t.disconnect)),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _busy = true);
    try {
      await AppScope.of(context).api!.disconnect(widget.service.id);
      await widget.onChanged();
    } catch (error) {
      if (mounted) showError(context, error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _connect() {
    final t = AppLocalizations.of(context)!;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(t.connectFromWeb)));
  }

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!;
    final colors = context.colors;
    final language = Localizations.localeOf(context).languageCode;
    final service = widget.service;
    final connection = widget.connection;
    final name = service.name.of(language);

    // Mêmes statuts et couleurs que la carte de service du web.
    final (String status, Color color) = !service.usesOAuth
        ? (t.serviceNoAccount, colors.textMuted)
        : connection == null
        ? (t.serviceNotConnected, colors.textMuted)
        : connection.active
        ? (t.serviceConnected, colors.success)
        : (t.serviceRevoked, colors.error);

    const small = Size(0, 44); // boutons « sm » du web
    Widget? button;
    if (service.usesOAuth && connection != null && connection.active) {
      button = OutlinedButton(
        onPressed: _busy ? null : () => _disconnect(name),
        style: OutlinedButton.styleFrom(
          minimumSize: small,
          textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
        ),
        child: Text(t.disconnect, semanticsLabel: '${t.disconnect} $name'),
      );
    } else if (service.usesOAuth) {
      // Un accès révoqué se reconnecte comme un nouveau.
      final text = connection == null ? t.connect : t.reconnect;
      button = FilledButton(
        onPressed: _busy ? null : _connect,
        style: FilledButton.styleFrom(
          minimumSize: small,
          textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
        ),
        child: Text(text, semanticsLabel: '$text $name'),
      );
    }

    return AreaCard(
      onTap: () => setState(() => _expanded = !_expanded),
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name,
                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: colors.text),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      status,
                      style: TextStyle(fontWeight: FontWeight.w600, color: color),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      t.serviceCounts(service.actions.length, service.reactions.length),
                      style: TextStyle(fontSize: 14, color: colors.textMuted),
                    ),
                  ],
                ),
              ),
              if (button != null) ...[const SizedBox(width: 12), button],
            ],
          ),
          if (_expanded) ...[
            const SizedBox(height: 12),
            if (service.actions.isNotEmpty)
              _NodeList(title: t.serviceActions, nodes: service.actions, language: language),
            if (service.reactions.isNotEmpty)
              _NodeList(title: t.serviceReactions, nodes: service.reactions, language: language),
          ],
        ],
      ),
    );
  }
}

/// Liste des Actions ou des REActions d'un service.
class _NodeList extends StatelessWidget {
  const _NodeList({required this.title, required this.nodes, required this.language});

  final String title;
  final List<CatalogNode> nodes;
  final String language;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: TextStyle(fontWeight: FontWeight.w600, color: colors.text),
          ),
          for (final node in nodes) Text('• ${node.name.of(language)}', style: TextStyle(color: colors.textMuted)),
        ],
      ),
    );
  }
}
