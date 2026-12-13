import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../data/models.dart';
import '../l10n/app_localizations.dart';
import '../theme.dart';
import '../widgets/form.dart';
import '../widgets/format.dart';
import '../widgets/layout.dart';
import '../widgets/load_view.dart';

/// Ce qu'un workflow a fait : ses exécutions, de la plus récente à la plus ancienne.
/// Route : GET /workflows/{id}/runs.
class RunsScreen extends StatelessWidget {
  const RunsScreen({super.key, required this.workflow});

  final WorkflowSummary workflow;

  @override
  Widget build(BuildContext context) {
    final api = AppScope.of(context).api!;
    final t = AppLocalizations.of(context)!;

    return Scaffold(
      appBar: AppBar(),
      body: LoadView<List<Run>>(
        load: () => api.runs(workflow.id),
        builder: (context, runs, reload) => ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            PageHeader(title: workflow.name, subtitle: t.runsTitle),
            const SizedBox(height: 24),
            if (runs.isEmpty) Text(t.runsEmpty, style: TextStyle(fontSize: 16, color: context.colors.textMuted)),
            for (final run in runs) ...[
              AreaCard(
                onTap: () =>
                    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => RunDetailScreen(runId: run.id))),
                child: Row(
                  children: [
                    RunStatusIcon(run.status),
                    const SizedBox(width: 12),
                    Expanded(child: RunBadge(run: run)),
                    Icon(Icons.chevron_right, color: context.colors.textMuted),
                  ],
                ),
              ),
              const SizedBox(height: 12),
            ],
          ],
        ),
      ),
    );
  }
}

/// Détail d'une exécution, étape par étape, avec l'erreur de l'étape qui a échoué.
/// Route : GET /runs/{id}.
class RunDetailScreen extends StatelessWidget {
  const RunDetailScreen({super.key, required this.runId});

  final String runId;

  @override
  Widget build(BuildContext context) {
    final api = AppScope.of(context).api!;
    final t = AppLocalizations.of(context)!;

    return Scaffold(
      appBar: AppBar(),
      body: LoadView<(RunDetail, List<CatalogService>)>(
        load: () => (api.run(runId), api.catalog()).wait,
        builder: (context, data, reload) {
          final (detail, catalog) = data;
          final colors = context.colors;
          final language = Localizations.localeOf(context).languageCode;
          final run = detail.run;
          final finished = run.finishedAt;
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
            children: [
              PageHeader(title: t.runDetailTitle),
              const SizedBox(height: 16),
              RunBadge(run: run),
              if (finished != null) ...[
                const SizedBox(height: 8),
                Text(
                  t.runDuration(finished.difference(run.startedAt).inSeconds),
                  style: TextStyle(color: colors.textMuted),
                ),
              ],
              const SizedBox(height: 24),
              Semantics(header: true, child: Text(t.runSteps, style: titleStyle(context, size: 22))),
              const SizedBox(height: 12),
              for (final step in detail.steps) ...[
                AreaCard(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      RunStatusIcon(step.success ? RunStatus.success : RunStatus.failed),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              step.service == null
                                  ? t.stepCondition
                                  : nodeLabel(catalog, step.service!, step.type ?? '', language),
                              style: TextStyle(fontWeight: FontWeight.w600, color: colors.text),
                            ),
                            if (step.service != null)
                              Text(
                                step.nodeKey == 'trigger' ? t.workflowTriggerLabel : t.stepReaction,
                                style: TextStyle(fontSize: 14, color: colors.textMuted),
                              ),
                            if (step.error != null) ...[const SizedBox(height: 8), ErrorBanner(step.error!)],
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
              ],
            ],
          );
        },
      ),
    );
  }
}

/// Statut et date d'une exécution, comme la colonne « Dernière exécution » du web (« Réussie · 07/12 17:48 »).
class RunBadge extends StatelessWidget {
  const RunBadge({super.key, required this.run});

  final Run run;

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!;
    final when = formatDateTime(context, run.startedAt);
    final badge = switch (run.status) {
      RunStatus.success => StatusBadge.success(t.runSuccessAt(when)),
      RunStatus.failed => StatusBadge.failed(t.runFailedAt(when)),
      RunStatus.running => StatusBadge.neutral(t.runRunningAt(when)),
    };
    return Align(alignment: Alignment.centerLeft, child: badge);
  }
}

/// Icône de statut. Forme différente pour chaque statut : l'information ne passe pas que par la couleur (WCAG 1.4.1).
/// Exclue de la lecture TalkBack : le statut est toujours écrit à côté.
class RunStatusIcon extends StatelessWidget {
  const RunStatusIcon(this.status, {super.key});

  final RunStatus status;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final (IconData icon, Color color) = switch (status) {
      RunStatus.success => (Icons.check_circle, colors.success),
      RunStatus.failed => (Icons.error, colors.error),
      RunStatus.running => (Icons.schedule, colors.textMuted),
    };
    return ExcludeSemantics(child: Icon(icon, color: color));
  }
}
