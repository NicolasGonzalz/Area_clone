# ADR-0011 : Comptes locaux : email comme identifiant, confirmation par mail, preuve des conditions d'utilisation

- **Date** : 07/12/2026
- **Statut** : Acceptée, implémentée (#19, #20, #114)
- **Décidé par** : Marin, après relecture du groupe

## Pourquoi un ADR
Le sujet parle de « nom d'utilisateur et mot de passe ». On a choisi autre chose. Ce choix touche aussi le RGPD, et
le refus d'une inscription quand le mail ne part pas.

## Options étudiées

| Sujet | Option écartée, et AREA avec elle | Pourquoi pas pour ce projet | Choix |
|---|---|---|---|
| Identifiant | Un nom d'utilisateur en plus de l'email : un deuxième champ unique, et un parcours « nom d'utilisateur oublié » | L'email est déjà obligatoire (confirmation) | **L'email est le nom d'utilisateur**, mis en minuscules |
| Confirmation | Pas de mail de confirmation : on peut créer un compte avec l'adresse de quelqu'un d'autre | Une réinitialisation du mot de passe enverrait le lien à un inconnu | **Lien par mail**, valable 24 h, à usage unique |
| Longueur du mot de passe | 15 caractères (NIST SP 800-63B, mot de passe seul facteur) | Plus contraignant que la référence française | **12 à 128 caractères** (ANSSI), sans règle de composition |
| Hachage | bcrypt : ignore tout ce qui dépasse 72 octets. scrypt (inclus dans `node:crypto`, aucune dépendance) | bcrypt : limite silencieuse. scrypt : viable, mais argon2id est le premier choix de l'OWASP et était déjà retenu dans [benchmark.md](../benchmark.md) | **argon2id** via `@node-rs/argon2` (binaires précompilés : il s'installe dans l'image Alpine sans compilation, vérifié par le build Docker), réglages par défaut (19 Mio, 2 passes, minimum OWASP) |
| Conditions d'utilisation | Une simple case côté web, rien en base | Impossible de prouver l'accord (RGPD) | **`accepted_terms: true` obligatoire**, `terms_accepted_at` et `terms_version` en base (`NOT NULL`) |
| Mail en échec | Créer le compte, puis tenter le mail | Compte impossible à confirmer, et réinscription refusée (409) | **Compte, jeton et mail dans une transaction** : si le mail ne part pas, rien n'est créé |

## Décision (détails)
- `TERMS_VERSION = "2026-12-02"` (`src/auth/terms.ts`) : la date de la page /terms du web. À changer en même temps que le texte.
- Login : 401 `invalid_credentials` pour un email inconnu comme pour un mauvais mot de passe. Pour un email inconnu, on vérifie un hash factice, donc le temps de réponse ne révèle pas si le compte existe. 403 `email_not_verified` seulement après un mot de passe correct.
- Le mailer est passé à `buildApp()` : SMTP en vrai, Mailpit en dev (http://localhost:8025), faux mailer dans les tests.

## Conséquences acceptées
- `POST /auth/register` répond 409 `email_taken` : il révèle qu'un email a un compte (accepté pour l'expérience utilisateur).
- Un lien expiré bloque le compte tant que « renvoyer le mail » n'existe pas (#126).
- Si le serveur SMTP est en panne, l'inscription échoue (500) plutôt que de créer des comptes à moitié.

## Preuves
`apps/server/test/auth.test.ts` (14 tests, dont le rollback quand le mail échoue) et `auth-core.test.ts`.
Contrôle négatif fait : avec le mail envoyé hors de la transaction, le test de rollback échoue.
