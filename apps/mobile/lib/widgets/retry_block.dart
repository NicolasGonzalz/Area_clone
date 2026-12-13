import 'dart:async';

import 'package:flutter/widgets.dart';

import '../data/api.dart';

/// Après un 429 du serveur (trop de tentatives de connexion ou d'inscription), garde le bouton désactivé pendant
/// le délai de `Retry-After`, comme le web (`useRetryBlock`). Le blocage se lève tout seul : jamais définitif.
mixin RetryBlock<T extends StatefulWidget> on State<T> {
  Timer? _timer;

  /// Vrai tant que le délai demandé par le serveur n'est pas écoulé.
  bool get blocked => _timer?.isActive ?? false;

  /// À appeler avec l'erreur d'un envoi : ne fait rien si ce n'est pas un 429 avec délai.
  void blockAfter(Object error) {
    if (error is! ApiException || error.status != 429 || error.retryAfter == null) return;
    _timer?.cancel();
    _timer = Timer(Duration(seconds: error.retryAfter!), () {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}
