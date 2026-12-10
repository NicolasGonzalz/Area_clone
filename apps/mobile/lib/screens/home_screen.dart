import 'package:flutter/material.dart';

import '../l10n/app_localizations.dart';
import 'account_screen.dart';
import 'services_screen.dart';
import 'workflows_screen.dart';

/// Accueil après connexion : trois onglets en bas de l'écran.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!;

    // Pas de barre de titre : chaque onglet affiche son titre en tête de page, comme le web.
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: switch (_tab) {
          0 => const WorkflowsScreen(),
          1 => const ServicesScreen(),
          _ => const AccountScreen(),
        },
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (index) => setState(() => _tab = index),
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.route_outlined),
            selectedIcon: const Icon(Icons.route),
            label: t.tabWorkflows,
          ),
          NavigationDestination(
            icon: const Icon(Icons.extension_outlined),
            selectedIcon: const Icon(Icons.extension),
            label: t.tabServices,
          ),
          NavigationDestination(
            icon: const Icon(Icons.person_outline),
            selectedIcon: const Icon(Icons.person),
            label: t.tabAccount,
          ),
        ],
      ),
    );
  }
}
