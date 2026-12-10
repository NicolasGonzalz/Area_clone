import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme.dart';

/// Les trois documents légaux, clés des fichiers assets/legal/{fr,en}.json.
enum LegalDocument { legalNotice, privacy, terms }

/// Affiche un document légal dans la langue de l'application.
/// Mêmes textes que le web (copie de apps/web/src/shared/legal).
class LegalScreen extends StatelessWidget {
  const LegalScreen({super.key, required this.document});

  final LegalDocument document;

  Future<Map<String, dynamic>> _load(String languageCode) async {
    final file = languageCode == 'fr' ? 'fr' : 'en';
    return jsonDecode(await rootBundle.loadString('assets/legal/$file.json')) as Map<String, dynamic>;
  }

  @override
  Widget build(BuildContext context) {
    final language = Localizations.localeOf(context).languageCode;
    return FutureBuilder(
      future: _load(language),
      builder: (context, snapshot) {
        final legal = snapshot.data;
        final doc = legal?[document.name] as Map<String, dynamic>?;
        return Scaffold(
          appBar: AppBar(title: Text(doc?['title'] as String? ?? '')),
          body: doc == null
              ? const Center(child: CircularProgressIndicator())
              : ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    Text(legal!['updated'] as String, style: TextStyle(color: context.colors.textMuted)),
                    for (final section in (doc['sections'] as List).cast<Map<String, dynamic>>()) ...[
                      const SizedBox(height: 20),
                      Semantics(
                        header: true,
                        child: Text(
                          section['title'] as String,
                          style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: context.colors.text),
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        section['body'] as String,
                        style: TextStyle(fontSize: 16, height: 1.4, color: context.colors.text),
                      ),
                    ],
                  ],
                ),
        );
      },
    );
  }
}
