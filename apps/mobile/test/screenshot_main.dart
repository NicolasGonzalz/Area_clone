// Point d'entrée des captures d'écran du README (docs/screenshots) : l'app branchée sur le faux serveur des tests,
// pour montrer tous les écrans avec les données du catalogue réel, même ceux dont la route serveur manque encore.
// flutter run --release -t test/screenshot_main.dart   (mot de passe : motdepasse-demo)
import 'package:area_mobile/main.dart';
import 'package:flutter/material.dart';

import 'fake_api.dart';

void main() => runApp(AreaApp(createApi: (_) => FakeAreaApi(delay: const Duration(milliseconds: 150))));
