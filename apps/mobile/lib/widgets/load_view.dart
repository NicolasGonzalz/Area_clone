import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../data/api.dart';
import '../l10n/app_localizations.dart';
import '../theme.dart';
import 'errors.dart';

/// Charge des données puis les affiche, avec un état de chargement, d'erreur (bouton Réessayer)
/// et le geste « tirer pour rafraîchir ». Si la session a expiré, renvoie à la connexion.
class LoadView<T> extends StatefulWidget {
  const LoadView({super.key, required this.load, required this.builder});

  final Future<T> Function() load;

  /// Construit l'écran avec les données. `reload` relance le chargement (après une modification par exemple).
  final Widget Function(BuildContext context, T data, Future<void> Function() reload) builder;

  @override
  State<LoadView<T>> createState() => _LoadViewState<T>();
}

class _LoadViewState<T> extends State<LoadView<T>> {
  T? _data;
  Object? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  Future<void> _reload() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await widget.load();
      if (mounted) setState(() => _data = data);
    } catch (error) {
      if (!mounted) return;
      if (error is ApiException && error.isUnauthorized) {
        AppScope.of(context).signOut();
        return;
      }
      setState(() => _error = error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!;
    final data = _data;

    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Semantics(
                liveRegion: true,
                child: Text(
                  errorMessage(t, _error!),
                  textAlign: TextAlign.center,
                  style: TextStyle(color: context.colors.error, fontSize: 16),
                ),
              ),
              const SizedBox(height: 16),
              OutlinedButton(onPressed: _reload, child: Text(t.retry)),
            ],
          ),
        ),
      );
    }
    if (data == null) {
      return Center(child: CircularProgressIndicator(semanticsLabel: t.loading));
    }
    return RefreshIndicator(
      onRefresh: _reload,
      child: Stack(
        children: [
          widget.builder(context, data, _reload),
          // Barre fine pendant un rechargement, sans cacher les données déjà affichées.
          if (_loading) const LinearProgressIndicator(minHeight: 2),
        ],
      ),
    );
  }
}
