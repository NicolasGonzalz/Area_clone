import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Garde la session entre deux lancements de l'application.
/// - Le jeton est un secret : il va dans le stockage sécurisé (Android Keystore), jamais en clair.
/// - L'adresse du serveur n'est pas secrète : elle va dans les préférences.
class SessionStore {
  const SessionStore();

  static const _tokenKey = 'session_token';
  static const _serverKey = 'server_url';
  static const _themeKey = 'theme';

  /// Adresse par défaut : le serveur de la machine hôte, vu depuis l'émulateur Android.
  static const defaultServer = 'http://10.0.2.2:8080';

  static const _secure = FlutterSecureStorage();

  Future<String> readServer() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_serverKey) ?? defaultServer;
  }

  Future<void> saveServer(String address) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_serverKey, address.trim());
  }

  Future<ThemeMode> readTheme() async {
    final prefs = await SharedPreferences.getInstance();
    return ThemeMode.values.asNameMap()[prefs.getString(_themeKey)] ?? ThemeMode.system;
  }

  Future<void> saveTheme(ThemeMode mode) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_themeKey, mode.name);
  }

  Future<String?> readToken() => _secure.read(key: _tokenKey);

  Future<void> saveToken(String token) => _secure.write(key: _tokenKey, value: token);

  Future<void> clearToken() => _secure.delete(key: _tokenKey);
}
