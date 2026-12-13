import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../data/models.dart';
import '../l10n/app_localizations.dart';
import '../theme.dart';
import '../widgets/errors.dart';
import '../widgets/layout.dart';
import '../widgets/load_view.dart';
import 'runs_screen.dart';

/// « Mes AREA » : les workflows de l'utilisateur, en cartes comme le tableau du web sur petit écran,
/// avec un interrupteur pour les activer ou les désactiver.
/// Routes : GET /workflows, POST /workflows/{id}/enable|disable, GET /about.json pour les noms des services.
/// La création et la modification se font sur le web (le builder est web uniquement, d'après le sujet).
class WorkflowsScreen extends StatelessWidget {
  const WorkflowsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final api = AppScope.of(context).api!;
    final t = AppLocalizations.of(context)!;

    return LoadView<(List<WorkflowSummary>, List<CatalogService>)>(
      // Les deux requêtes partent en même temps.
      load: () async {
        final (workflows, catalog) = await (api.workflows(), api.catalog()).wait;
        return (workflows, catalog);
      },
      builder: (context, data, reload) {
        final (workflows, catalog) = data;
        // StatefulBuilder : le compteur « actifs » suit les interrupteurs sans recharger la liste.
        return StatefulBuilder(
          builder: (context, setList) {
            final active = workflows.where((w) => w.enabled).length;
            return ListView(
              padding: const EdgeInsets.fromLTRB(16, 24, 16, 24),
              children: [
                PageHeader(
                  title: t.tabWorkflows,
                  subtitle: workflows.isEmpty ? null : t.workflowsSummary(workflows.length, active),
                ),
                const SizedBox(height: 24),
                if (workflows.isEmpty)
                  Text(t.workflowsEmpty, style: TextStyle(fontSize: 16, color: context.colors.textMuted)),
                for (final workflow in workflows) ...[
                  _WorkflowCard(
                    key: ValueKey(workflow.id),
                    workflow: workflow,
                    catalog: catalog,
                    onChanged: (updated) => setList(() => workflows[workflows.indexOf(workflow)] = updated),
                  ),
                  const SizedBox(height: 12),
                ],
              ],
            );
          },
        );
      },
    );
  }
}

class _WorkflowCard extends StatefulWidget {
  const _WorkflowCard({super.key, required this.workflow, required this.catalog, required this.onChanged});

  final WorkflowSummary workflow;
  final List<CatalogService> catalog;

  /// Nouvel état renvoyé par le serveur après activer / désactiver.
  final ValueChanged<WorkflowSummary> onChanged;

  @override
  State<_WorkflowCard> createState() => _WorkflowCardState();
}

class _WorkflowCardState extends State<_WorkflowCard> {
  late WorkflowSummary _workflow = widget.workflow;
  bool _saving = false;

  @override
  void didUpdateWidget(_WorkflowCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    _workflow = widget.workflow; // données rechargées (tirer pour rafraîchir)
  }

  Future<void> _toggle(bool enabled) async {
    setState(() => _saving = true);
    try {
      final updated = await AppScope.of(context).api!.setEnabled(_workflow.id, enabled);
      if (!mounted) return;
      setState(() => _workflow = updated);
      widget.onChanged(updated);
    } catch (error) {
      if (mounted) showError(context, error); // l'interrupteur garde son ancienne position
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!;
    final colors = context.colors;
    final language = Localizations.localeOf(context).languageCode;
    final label = TextStyle(fontSize: 14, color: colors.textMuted);

    return AreaCard(
      onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => RunsScreen(workflow: _workflow))),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  _workflow.name,
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: colors.text),
                ),
                const SizedBox(height: 8),
                Text(t.workflowTriggerLabel, style: label),
                Text(
                  nodeLabel(widget.catalog, _workflow.triggerService, _workflow.triggerType, language),
                  style: TextStyle(color: colors.text),
                ),
                if (!_workflow.enabled) ...[const SizedBox(height: 8), StatusBadge.neutral(t.workflowPaused)],
              ],
            ),
          ),
          const SizedBox(width: 12),
          Column(
            children: [
              Text(_workflow.enabled ? t.workflowOn : t.workflowOff, style: label),
              // L'interrupteur seul ne dit pas ce qu'il active : TalkBack lit « Activer <nom> ».
              Semantics(
                label: t.workflowEnableLabel(_workflow.name),
                child: Switch(value: _workflow.enabled, onChanged: _saving ? null : _toggle),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
