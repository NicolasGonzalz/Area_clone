import 'dart:convert';
import 'dart:io';

import 'package:area_mobile/data/api.dart';
import 'package:area_mobile/data/google_login.dart';
import 'package:area_mobile/data/server_check.dart';
import 'package:area_mobile/data/validation.dart';
import 'package:area_mobile/main.dart';
import 'package:area_mobile/widgets/layout.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fake_api.dart';

/// L'application branchée sur le faux serveur, sans délai réseau.
Widget fakeApp() => AreaApp(createApi: (_) => FakeAreaApi());

Future<void> signIn(WidgetTester tester, {String password = 'motdepasse-demo'}) async {
  await tester.enterText(find.byType(TextField).at(1), 'demo@area.dev');
  await tester.enterText(find.byType(TextField).at(2), password);
  await tapVisible(tester, find.text('Sign in'));
  await tester.pumpAndSettle();
}

/// Écran de téléphone courant (360 x 800 dp) au lieu des 800 x 600 par défaut des tests.
void phoneScreen(WidgetTester tester) {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

/// Lance l'application sur un écran de téléphone.
Future<void> pumpApp(WidgetTester tester) async {
  phoneScreen(tester);
  await tester.pumpWidget(fakeApp());
  await tester.pumpAndSettle();
}

/// Fait défiler jusqu'à l'élément puis appuie dessus.
Future<void> tapVisible(WidgetTester tester, Finder finder) async {
  // Une liste ne construit pas ce qui est loin sous l'écran : on la fait défiler jusqu'à l'élément.
  if (finder.evaluate().isEmpty) {
    await tester.scrollUntilVisible(finder, 300, scrollable: find.byType(Scrollable).first);
  }
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });

  group('connexion', () {
    testWidgets('affiche les erreurs si on se connecte avec des champs vides', (tester) async {
      await pumpApp(tester);

      await tapVisible(tester, find.text('Sign in'));
      await tester.pump();

      expect(find.text('This field is required.'), findsNWidgets(2));
    });

    testWidgets('passe en français avec le bouton FR', (tester) async {
      await pumpApp(tester);

      await tapVisible(tester, find.text('FR'));
      await tester.pumpAndSettle();

      expect(find.text('Se connecter'), findsOneWidget);
    });

    testWidgets('affiche le message du serveur si le mot de passe est faux', (tester) async {
      await pumpApp(tester);

      await signIn(tester, password: 'mauvais-mot-de-passe');

      expect(find.text('Incorrect email or password.'), findsOneWidget);
    });

    testWidgets('ouvre les workflows après la connexion et garde le jeton', (tester) async {
      await pumpApp(tester);

      await signIn(tester);

      expect(find.text('Météo du salon sur demande'), findsOneWidget);
      expect(await const FlutterSecureStorage().read(key: 'session_token'), 'fake-token');
    });

    testWidgets('reprend la session gardée au démarrage', (tester) async {
      FlutterSecureStorage.setMockInitialValues({'session_token': 'fake-token'});
      await pumpApp(tester);

      expect(find.text('Alerte pluie sur Discord'), findsOneWidget);
    });

    testWidgets('la déconnexion efface le jeton et revient à la connexion', (tester) async {
      FlutterSecureStorage.setMockInitialValues({'session_token': 'fake-token'});
      await pumpApp(tester);

      await tapVisible(tester, find.text('Settings'));
      await tester.pumpAndSettle();
      await tapVisible(tester, find.text('Sign out'));
      await tester.pumpAndSettle();

      expect(find.text('Sign in'), findsOneWidget);
      expect(await const FlutterSecureStorage().read(key: 'session_token'), isNull);
    });
  });

  testWidgets('passe en thème sombre depuis les paramètres et le garde', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'session_token': 'fake-token'});
    await pumpApp(tester);

    await tapVisible(tester, find.text('Settings'));
    await tester.pumpAndSettle();
    await tapVisible(tester, find.text('Dark'));
    await tester.pumpAndSettle();

    expect(Theme.of(tester.element(find.text('Dark'))).brightness, Brightness.dark);
    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('theme'), 'dark');
  });

  group('workflows', () {
    setUp(() => FlutterSecureStorage.setMockInitialValues({'session_token': 'fake-token'}));

    testWidgets('refuse d\'activer un workflow dont le service est expiré', (tester) async {
      phoneScreen(tester);
      await tester.pumpWidget(AreaApp(createApi: (_) => FakeAreaApi(revokedServices: {'discord'})));
      await tester.pumpAndSettle();

      // 4e workflow : déclenché par Discord, dont l'accès est révoqué pour ce test.
      final toggle = find.descendant(
        of: find.ancestor(of: find.text('Résumé du salon projet'), matching: find.byType(AreaCard)),
        matching: find.byType(Switch),
      );
      await tapVisible(tester, toggle);
      await tester.pumpAndSettle();

      expect(find.text('Cannot enable: a service of this workflow is not connected.'), findsOneWidget);
      expect(tester.widget<Switch>(toggle).value, isFalse);
    });

    testWidgets('montre les exécutions puis le détail avec l\'erreur', (tester) async {
      await pumpApp(tester);

      await tapVisible(tester, find.text('Alerte pluie sur Discord'));
      await tester.pumpAndSettle();
      await tapVisible(tester, find.textContaining('Failed'));
      await tester.pumpAndSettle();

      expect(find.text('Run details'), findsOneWidget);
      expect(find.textContaining('salon introuvable'), findsOneWidget);
    });
  });

  testWidgets('l\'inscription exige d\'accepter les conditions', (tester) async {
    await pumpApp(tester);

    await tapVisible(tester, find.text('Create an account'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).at(0), 'nouveau@example.com');
    await tester.enterText(find.byType(TextField).at(1), 'un-mot-de-passe-long');
    await tester.enterText(find.byType(TextField).at(2), 'un-mot-de-passe-long');
    await tapVisible(tester, find.text('Create my account'));
    await tester.pump();

    expect(find.text('You must accept the terms to create an account.'), findsOneWidget);
  });

  group('règles des champs', () {
    test("refuse une adresse de serveur qui n'est pas une URL http(s)", () {
      expect(isValidServerAddress('http://10.0.2.2:8080'), isTrue);
      expect(isValidServerAddress('https://area.example.com'), isTrue);
      expect(isValidServerAddress('10.0.2.2:8080'), isFalse);
      expect(isValidServerAddress('ftp://server'), isFalse);
    });

    test('reconnaît une adresse email', () {
      expect(isValidEmail('lea@example.com'), isTrue);
      expect(isValidEmail('lea@example'), isFalse);
      expect(isValidEmail('lea example.com'), isFalse);
    });
  });

  group('client HTTP', () {
    test('envoie le jeton en Bearer et lit le code d\'erreur du contrat', () async {
      late http.Request sent;
      final api = HttpAreaApi(
        'http://serveur/',
        client: MockClient((request) async {
          sent = request;
          return http.Response(jsonEncode({'error': 'email_not_verified', 'message': '...'}), 403);
        }),
      )..token = 'abc';

      await expectLater(
        api.me(),
        throwsA(
          isA<ApiException>()
              .having((e) => e.status, 'status', 403)
              .having((e) => e.code, 'code', 'email_not_verified'),
        ),
      );
      expect(sent.url.toString(), 'http://serveur/me');
      expect(sent.headers['Authorization'], 'Bearer abc');
    });

    test('envoie les identifiants à /auth/token', () async {
      late http.Request sent;
      final api = HttpAreaApi(
        'http://serveur',
        client: MockClient((request) async {
          sent = request;
          return http.Response(jsonEncode({'token': 't', 'expires_at': '2027-01-01T00:00:00Z'}), 200);
        }),
      );

      final session = await api.login('lea@example.com', 'motdepasse-long');

      expect(session.token, 't');
      expect(sent.method, 'POST');
      expect(jsonDecode(sent.body), {'email': 'lea@example.com', 'password': 'motdepasse-long'});
    });
  });

  test('les textes légaux sont identiques à ceux du web', () {
    for (final language in ['fr', 'en']) {
      final mobile = File('assets/legal/$language.json').readAsStringSync();
      final web = File('../web/src/shared/legal/$language.json').readAsStringSync();
      expect(jsonDecode(mobile), jsonDecode(web), reason: 'recopier apps/web/src/shared/legal/$language.json');
    }
  });

  testWidgets('le compteur d\'actifs suit l\'interrupteur', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'session_token': 'fake-token'});
    await pumpApp(tester);
    expect(find.text('4 workflows · 2 active'), findsOneWidget);

    final toggle = find.descendant(
      of: find.ancestor(of: find.text('Canicule sur Discord'), matching: find.byType(AreaCard)),
      matching: find.byType(Switch),
    );
    await tapVisible(tester, toggle);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('4 workflows · 3 active'),
      -300,
      scrollable: find.byType(Scrollable).first,
    );

    expect(find.text('4 workflows · 3 active'), findsOneWidget);
  });

  group('trop de tentatives (429)', () {
    testWidgets('bloque le bouton pendant le délai donné par le serveur, puis le rend', (tester) async {
      await pumpApp(tester);
      await tester.enterText(find.byType(TextField).at(1), 'bloque@example.com');
      await tester.enterText(find.byType(TextField).at(2), 'motdepasse-demo');
      await tapVisible(tester, find.text('Sign in'));
      await tester.pumpAndSettle();

      expect(find.text('Too many attempts. Try again in 2 min.'), findsOneWidget);
      final button = find.widgetWithText(FilledButton, 'Sign in');
      expect(tester.widget<FilledButton>(button).onPressed, isNull);

      await tester.pump(const Duration(seconds: 91)); // jamais bloqué définitivement
      expect(tester.widget<FilledButton>(button).onPressed, isNotNull);
    });

    test('lit le délai dans l\'en-tête Retry-After', () async {
      final api = HttpAreaApi(
        'http://area.test',
        client: MockClient(
          (request) async => http.Response(
            jsonEncode({'error': 'too_many_requests', 'message': '...'}),
            429,
            headers: {'retry-after': '42'},
          ),
        ),
      );

      await expectLater(
        api.login('lea@example.com', 'motdepasse-long'),
        throwsA(
          isA<ApiException>().having((e) => e.status, 'status', 429).having((e) => e.retryAfter, 'retryAfter', 42),
        ),
      );
    });
  });

  group('connexion Google (PKCE)', () {
    test('le défi est le SHA-256 du secret en base64url, sans « = »', () {
      // Valeur calculée à part : base64.urlsafe_b64encode(hashlib.sha256(verifier).digest()) en Python.
      expect(
        GoogleLogin.codeChallenge('dBjftJeZ4CVP-mJPoKvWm1ufh5stq4CqIA3Pi0yiI2M'),
        'AAihgVvKx23omsjOyAPmq51MvSifbOoHkcjfW-VGnq0',
      );
      expect(GoogleLogin.randomToken(64), matches(RegExp(r'^[A-Za-z0-9._~-]{64}$')));
    });

    test('échange le code reçu avec le secret et obtient une session', () async {
      final api = FakeAreaApi();
      final login = GoogleLogin(api, (url) async {
        final state = Uri.parse(url).queryParameters['state'];
        return 'area://auth/callback?code=code-google&state=$state';
      });

      expect((await login.signIn()).token, 'fake-token');
    });

    test('refuse un retour dont le state ne correspond pas à la demande', () async {
      final login = GoogleLogin(FakeAreaApi(), (url) async => 'area://auth/callback?code=code-google&state=autre');

      await expectLater(login.signIn(), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'invalid_state')));
    });

    test('transmet l\'erreur renvoyée par le serveur', () async {
      final login = GoogleLogin(FakeAreaApi(), (url) async => 'area://auth/callback?error=email_taken&state=x');

      await expectLater(login.signIn(), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'email_taken')));
    });

    test('demande l\'URL Google en client mobile avec le défi PKCE', () async {
      late http.Request sent;
      final api = HttpAreaApi(
        'http://area.test',
        client: MockClient((request) async {
          sent = request;
          return http.Response(jsonEncode({'url': 'https://accounts.google.com/o/oauth2/auth'}), 200);
        }),
      );

      await api.googleAuthorizeUrl(codeChallenge: 'c' * 43, state: 's', acceptedTerms: true);

      expect(sent.url.path, '/auth/oidc/google/authorize');
      expect(sent.url.queryParameters, {
        'client': 'mobile',
        'code_challenge': 'c' * 43,
        'client_state': 's',
        'accepted_terms': 'true',
      });
    });
  });
}
