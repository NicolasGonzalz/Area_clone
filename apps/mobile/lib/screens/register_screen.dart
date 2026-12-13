import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../data/validation.dart';
import '../l10n/app_localizations.dart';
import '../theme.dart';
import '../widgets/errors.dart';
import '../widgets/form.dart';
import '../widgets/retry_block.dart';
import '../widgets/google_button.dart';
import '../widgets/layout.dart';
import 'legal_screen.dart';

/// Création d'un compte local : POST /auth/register. Mêmes champs que la page d'inscription du web.
/// Le serveur envoie un email de confirmation ; le compte ne peut pas se connecter avant.
class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key, required this.server});

  /// Adresse saisie sur l'écran de connexion.
  final String server;

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> with RetryBlock {
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _acceptedTerms = false;
  bool _passwordVisible = false;
  bool _submitted = false;
  bool _sending = false;
  String? _error;

  String? _emailError(AppLocalizations t) {
    final email = _email.text.trim();
    if (email.isEmpty) return t.fieldRequired;
    if (!isValidEmail(email)) return t.invalidEmail;
    return null;
  }

  String? _passwordError(AppLocalizations t) {
    if (_password.text.isEmpty) return t.fieldRequired;
    if (_password.text.length < minPasswordLength) return t.passwordTooShort;
    return null;
  }

  String? _confirmError(AppLocalizations t) {
    if (_confirm.text.isEmpty) return t.fieldRequired;
    if (_confirm.text != _password.text) return t.passwordMismatch;
    return null;
  }

  Future<void> _register() async {
    final t = AppLocalizations.of(context)!;
    setState(() {
      _submitted = true;
      _error = null;
    });
    if (_emailError(t) != null || _passwordError(t) != null || _confirmError(t) != null || !_acceptedTerms) return;

    setState(() => _sending = true);
    final api = AppScope.of(context).createApi(widget.server);
    try {
      await api.register(_email.text.trim(), _password.text);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(t.registerDone)));
      Navigator.of(context).pop(); // retour à la connexion
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = errorMessage(t, error);
        blockAfter(error);
      });
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  void _openLegal(LegalDocument document) {
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => LegalScreen(document: document)));
  }

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = AppLocalizations.of(context)!;
    final colors = context.colors;
    final termsError = _submitted && !_acceptedTerms;

    Widget passwordToggle() => IconButton(
      tooltip: _passwordVisible ? t.hidePassword : t.showPassword,
      icon: Icon(_passwordVisible ? Icons.visibility_off : Icons.visibility),
      onPressed: () => setState(() => _passwordVisible = !_passwordVisible),
    );

    return Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              PageHeader(title: t.registerTitle, subtitle: t.registerSubtitle),
              const SizedBox(height: 32),
              FieldLabel(t.emailLabel),
              TextField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
                autocorrect: false,
                textInputAction: TextInputAction.next,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(hintText: t.emailLabel, errorText: _submitted ? _emailError(t) : null),
              ),
              const SizedBox(height: 24),
              FieldLabel(t.passwordLabel),
              TextField(
                controller: _password,
                obscureText: !_passwordVisible,
                autofillHints: const [AutofillHints.newPassword],
                autocorrect: false,
                enableSuggestions: false,
                textInputAction: TextInputAction.next,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  hintText: t.passwordLabel,
                  helperText: t.passwordTooShort, // la règle est visible avant l'erreur
                  errorText: _submitted ? _passwordError(t) : null,
                  suffixIcon: passwordToggle(),
                ),
              ),
              const SizedBox(height: 24),
              FieldLabel(t.confirmPasswordLabel),
              TextField(
                controller: _confirm,
                obscureText: !_passwordVisible,
                autofillHints: const [AutofillHints.newPassword],
                autocorrect: false,
                enableSuggestions: false,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  hintText: t.confirmPasswordLabel,
                  errorText: _submitted ? _confirmError(t) : null,
                  suffixIcon: passwordToggle(),
                ),
              ),
              const SizedBox(height: 16),
              // Case obligatoire : le contrat n'accepte que `accepted_terms: true`.
              CheckboxListTile(
                value: _acceptedTerms,
                onChanged: (value) => setState(() => _acceptedTerms = value ?? false),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
                title: Text(t.acceptTerms),
                subtitle: termsError ? Text(t.termsRequired, style: TextStyle(color: colors.error)) : null,
              ),
              Wrap(
                spacing: 8,
                children: [
                  TextButton(onPressed: () => _openLegal(LegalDocument.terms), child: Text(t.terms)),
                  TextButton(onPressed: () => _openLegal(LegalDocument.privacy), child: Text(t.privacy)),
                ],
              ),
              const SizedBox(height: 16),
              if (_error != null) ...[ErrorBanner(_error!), const SizedBox(height: 24)],
              FilledButton(
                onPressed: _sending || blocked ? null : _register,
                child: _sending
                    ? SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.5,
                          color: colors.textInverse,
                          semanticsLabel: t.loading,
                        ),
                      )
                    : Text(t.registerButton),
              ),
              const SizedBox(height: 24),
              OrDivider(t.or),
              const SizedBox(height: 24),
              // Même case des conditions : le serveur refuse de créer un compte Google sans elle.
              GoogleButton(
                server: () => widget.server,
                acceptedTerms: () => _acceptedTerms,
                onError: (message) => setState(() {
                  _error = message;
                  if (message != null) _submitted = true;
                }),
              ),
              const SizedBox(height: 32),
              AuthSwitchLink(text: t.hasAccount, link: t.loginButton, onPressed: () => Navigator.of(context).pop()),
            ],
          ),
        ),
      ),
    );
  }
}
