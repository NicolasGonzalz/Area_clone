# Décisions d'architecture (ADR)

Une décision importante = un fichier. Chaque ADR donne le contexte, les vraies alternatives (écartées **pour ce
projet**, pas déclarées mauvaises en général), la décision et ce qu'on accepte en échange. Il est daté et porte un
statut. Une décision remplacée n'est jamais effacée : elle pointe vers celle qui la remplace.

Les choix de stack (Fastify, PostgreSQL + Drizzle, React, Flutter) sont dans les documents de sélection, avec leurs
PoC : [benchmark.md](../benchmark.md). Les ADR ci-dessous notent ce qui a été décidé **en codant**. Les réglages plus
petits (purge à 30 jours, timeout de 10 s, un compte par service…) sont dans [schema-db.md](../schema-db.md),
section 3.

| ADR | Décision | Date | Statut |
|---|---|---|---|
| [0001](0001-workflow-jsonb-et-runs-file.md) | Un workflow en un seul JSONB, `runs` = file et historique | 30/11/2026 | Remplacée par 0002 |
| [0002](0002-moteur-noeuds-et-file-jobs.md) | **Moteur** : nœuds à clé stable, dédup unique, file `jobs` séparée de l'historique | 01/12/2026 | Acceptée |
| [0003](0003-webhooks-recus-par-api.md) | Webhooks reçus par l'api, enregistrés par la fonction partagée du worker | 02/12/2026 | Acceptée |
| [0004](0004-services-calendar-et-discord-bot.md) | Google Calendar remplace Timer, Discord passe par un bot | 01/12/2026 | Acceptée, révisée le 12/12 (Calendar au Final) |
| [0005](0005-deux-processus-une-image.md) | Deux processus, une image, migrations dans un service à part | 02/12/2026 | Acceptée |
| [0006](0006-tests-sur-base-test-dediee.md) | Tests sur un vrai PostgreSQL, base `_test` dédiée | 02/12/2026 | Acceptée |
| [0007](0007-sessions-opaques.md) | Sessions opaques hachées plutôt que JWT | 02/12/2026 | Acceptée |
| [0008](0008-bearer-pour-tous-les-clients.md) | Contrat 0.1.0 : Bearer pour tous les clients | 02/12/2026 | Remplacée par 0009 |
| [0009](0009-cookie-web-bearer-mobile.md) | Web en cookie HttpOnly + contrôle d'Origin, mobile en Bearer | 07/12/2026 | Acceptée |
| [0010](0010-login-oidc-web-et-mobile.md) | Login OIDC : retour choisi par le serveur, liaison au navigateur, PKCE + code d'échange | 07/12/2026 | Acceptée |
| [0011](0011-comptes-locaux.md) | Comptes locaux : email identifiant, confirmation par mail, preuve des CGU | 07/12/2026 | Acceptée |
| [0012](0012-chiffrement-des-jetons.md) | Jetons OAuth chiffrés au repos (AES-256-GCM, clés versionnées) | 12/12/2026 | Acceptée |
| [0013](0013-client-mobile-flutter.md) | Client mobile en Flutter au lieu de Kotlin, login Google par navigateur et `area://` | 09/12/2026 | Acceptée |
| [0014](0014-retry-reprise-et-idempotence.md) | **ENG-RETRY** : retry dans la file Postgres, reprise du run, clé d'idempotence, dead letter | 14/12/2026 | Acceptée |

## Écrire un nouvel ADR
Copier la structure d'un ADR existant : date, statut, décidé par, « Pourquoi un ADR », contexte, options (avec « à
quoi ressemblerait AREA »), décision, conséquences acceptées, preuves. Pour remplacer une décision, passer
l'ancienne en « Remplacée par ADR-xxxx » et ajouter « Remplace : ADR-yyyy » dans la nouvelle.
