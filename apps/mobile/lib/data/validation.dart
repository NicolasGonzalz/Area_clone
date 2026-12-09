// Règles des champs, alignées sur le contrat (schémas Credentials et RegisterInput de openapi.yaml).

/// Longueur minimale du mot de passe (recommandation ANSSI, sans règle de composition).
const minPasswordLength = 12;

/// Vérification simple côté téléphone, pour un message immédiat. Le serveur vérifie à nouveau.
bool isValidEmail(String email) => RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email.trim());
