# Planning et pilotage

Le plan vit dans le **GitHub Project** : https://github.com/users/NicolasGonzalz/projects/2. Cette page explique
comment il est construit, comment nous le suivons et ce qui a changé depuis le début.

## Comment le plan est construit

- **Une issue = une tâche actionnable**, avec des critères d'acceptation cochables.
- **Chaque tâche a** : un responsable, un jalon (milestone), une date de début et une échéance, une estimation en
  heures, une priorité et ses dépendances (« blocked by » de GitHub).
- **Les epics** regroupent les tâches par domaine (auth, moteur, web, mobile…). Leurs dates couvrent celles de
  leurs sous-tâches.
- **Vue Roadmap** du Project : les tâches sur une frise, avec `Début` et `Échéance` comme dates.

## Calendrier jusqu'au MVP

Soutenance MVP visée le **vendredi 18/12/2026**.

| Période | Objectif | Ce qui doit être fini |
|---|---|---|
| 02/12 → 06/12 | **Rattrapage du Plan** et fondations | Retours de la soutenance traités (back-end, architecture, features, périmètre produit). Contrat API v1 tranché. Compose serveur + web, CI réelle, modèle de workflow, login local, écran de connexion mobile. |
| 07/12 → 13/12 | **Cœur fonctionnel** | OIDC Google, connexions OAuth2 aux services, validation et clés `{{ … }}`, exécution d'un workflow, catalogue `about.json`, début du builder. SEC-DEPS dans la CI. |
| 14/12 → 18/12 | **Bout en bout** | Hooks autonomes, historique, activation. Builder web, liste des workflows sur mobile. Tests du moteur, docs d'architecture, plan mis à jour. **Démo MVP.** |
| 04/01 → 22/01 | **Final** (dates provisoires) | Services restants pour atteindre le catalogue (5 services dont 3 en OAuth2, A+R ≥ 10), connexion des services depuis le mobile, toutes les features finies avec les preuves au format du sujet, audits WCAG des deux clients, HOWTOCONTRIBUTE.md, post-mortem, soutenance. |

### Où on en est au 13/12

| Prévu | État |
|---|---|
| Compose serveur + web + APK, CI réelle | Fait. CI verte sur `main`, miroir Epitech à jour. `docker compose up` demande une clé de chiffrement créée à la main (README). |
| Login local, OIDC Google (web et mobile), limite d'essais | Fait (#158, #160, #162, #164). |
| Connexions OAuth2 aux services, exécution, hooks, historique, activation | Fait côté serveur et web (#152, #157, #159, #163). Sur mobile : historique, état des services, activation. |
| Services du MVP | **Météo, Discord, GitHub** au lieu de GitHub, Gmail, Discord (voir le journal du 12/12). |
| Builder web, liste des workflows mobile | Fait. |
| Démo de bout en bout (déclencheur + condition + 2 réactions) | Chemin couvert par les tests ; vidéo de démo en cours avec les vrais secrets (bot Discord, OpenWeather). |
| Docs d'architecture, plan mis à jour | 13 ADR, `schema-db.md`, README racine ; ce plan. |

**Points de features observables au MVP** (le sujet demande au moins le tiers des 11 points) :

| Feature | Points | État au 14/12 |
|---|---|---|
| ENG-ADR | 1 | Fait : 14 ADR datés, alternatives et remplacements chaînés. |
| SEC-CRYPTO | 2 | Fait : jetons OAuth en AES-256-GCM, clés versionnées ([ADR-0012](adr/0012-chiffrement-des-jetons.md)). |
| SEC-AUTH | 2 | En partie : PKCE et `state` sur le web et le mobile, adresses de retour fixées par le serveur, limite d'essais avec 429 et `Retry-After` sur les deux clients. Reste : journal des essais bloqués et document de preuves. |
| SEC-DEPS | 1 | En partie : `npm audit` du web dans la CI. Reste : serveur, mobile, rapport. |
| ENG-RETRY | 2 | Fait le 14/12 : retries bornés et croissants dans la file Postgres (réglables, annoncés au démarrage), reprise du run sans refaire les étapes faites, clé d'idempotence (nonce Discord), dead letter consultable et rejouable par l'API, prouvés par le PoC #108 (worker tué 4 fois : 0 effet en double sur 200). Voir [eng-retry.md](eng-retry.md). |
| ENG-TEMPLATES | 3 | En partie depuis le 14/12 (#171) : export et import d'une AREA en fichier JSON versionné depuis le web, sans identifiant ni jeton, service manquant nommé, fichier modifié refusé par une empreinte SHA-256 ([templates.md](templates.md)). Reste : signature serveur contre une falsification volontaire. |

Soit 5 points faits (ENG-ADR, SEC-CRYPTO, ENG-RETRY) et 3 features avancées, au-dessus du tiers (3,7 points). L'annonce du 02/12 (« SEC-DEPS
avancé au MVP ») ne s'est pas faite : le temps est allé au branchement des clients sur le vrai serveur.

## Chemin critique

Les tâches dont un retard décale directement la démo MVP :

```
Contrat API v1 ──► Login local ──► Login web / mobile
Modèle de workflow ──► Clés {{ … }} ──► Exécution ──► Hooks ──► Démo MVP
Interface Service + Connexions OAuth2 ──► Services du MVP (Météo, Discord, GitHub) ──► Démo MVP
Catalogue about.json ──► Builder web ──► Démo MVP
```

Le moteur de workflow et les services passent tous par le back. C'est la charge la plus lourde du MVP (voir les
risques).

## Suivi

| Quand | Quoi | Qui |
|---|---|---|
| Chaque lundi | **Revue du Project** : statuts mis à jour, tâches en retard replanifiées, risques relus. Les changements notables sont ajoutés au journal ci-dessous. | Toute l'équipe |
| Mercredi et vendredi | Point court sur Discord : ce qui avance, ce qui bloque. | Toute l'équipe |
| À chaque PR | Revue obligatoire par un autre membre. La PR référence son issue (`Closes #…`). | L'auteur et un relecteur |

Indicateur suivi : le **nombre de tâches terminées par rapport à celles prévues à date**, lu dans l'onglet
Insights du Project. Une tâche dont l'échéance est dépassée sans être finie est soit replanifiée, soit découpée,
soit retirée, et la décision est notée.

## Risques

| Risque | Effet | Ce que nous faisons |
|---|---|---|
| Le back concentre le chemin critique (moteur, auth, services) | Retard de la démo MVP | Deux personnes sur le back. Le web et le mobile avancent sur des données simulées tant que les routes n'existent pas. |
| ~~Routes du back utiles au mobile pas encore livrées~~ | Résolu le 13/12 | Tous les écrans mobiles sont branchés au vrai serveur. Le faux serveur ne sert plus qu'aux tests. |
| Connexion des services réservée au web ([ADR-0010](adr/0010-login-oidc-web-et-mobile.md)) | Le catalogue est compté sur le client le moins complet : 0 service OAuth2 connectable sur mobile | Sans effet au MVP (seul le tiers est demandé). Variante mobile de `/connections/{service}/authorize` prévue au Final. |
| Démo dépendante des secrets (bot Discord, OpenWeather, applications OAuth) | Démo en direct qui échoue | Vidéo de secours enregistrée avant le 18/12, secrets vérifiés la veille. |
| ~~Une feature à 0 (ENG-RETRY : 2 points sur 11)~~ | Feature non livrée au Final, et défense individuelle faible pour son responsable | Levé le 14/12 : ENG-RETRY livré avec son PoC ([eng-retry.md](eng-retry.md)). ENG-TEMPLATES a démarré le 14/12 (#171). La sélection est gardée telle quelle. |
| Relecture des PR non tenue | Personne ne peut expliquer le code d'un autre ; régression de `main` le 11/12 | Relecture par un autre membre avant tout merge, à partir du 14/12 (GitHub ne peut pas l'imposer sur un dépôt privé gratuit). |
| Webhook GitHub injoignable en local | Pas de déclencheur GitHub en démo | Tunnel (Cloudflare Tunnel) et vidéo de secours. |
| Application Google en mode test (et Spotify au Final) | Comptes à reconnecter, utilisateurs limités | Comptes de démo ajoutés à l'avance, reconnexion la veille. |
| Vacances entre le MVP et le Final | Peu d'avancement | Dates du Final provisoires, à confirmer à la reprise. |

## Journal des évolutions du plan

| Date | Changement | Pourquoi | Conséquence |
|---|---|---|---|
| 23/11 | Plan initial : 75 tâches, 3 jalons | Découpage du sujet | Aucune date ni dépendance : le plan n'était pas pilotable. |
| 30/11 | Mobile : React Native remplacé par Kotlin + Compose | L'encadrement attend un client natif | Un langage de plus. Client API généré depuis `openapi.yaml` pour garder le contrat commun. |
| 02/12 | Soutenance du Plan : 15/36 | Planning jugé non tenu à jour (0/7), périmètre produit absent (0/6) | Ajout d'un epic de rattrapage, des issues de features, de dates, d'estimations et de dépendances. Revue hebdomadaire mise en place. |
| 02/12 | MVP fixé au 18/12 | Dernier jour avant les vacances | Trois sprints courts jusqu'au MVP. |
| 02/12 | Services fixés : GitHub, Gmail, Calendar, Discord, Spotify, Météo | Cas d'usage réels de l'équipe ([product-scope.md](product-scope.md)) | MVP limité à GitHub, Gmail et Discord. Calendar, Spotify et Météo passent au Final. |
| 02/12 | Services et historique mobile décalés au Final | Charge du mobile (Kotlin à apprendre, infra, SEC-AUTH) | Le mobile du MVP couvre connexion et liste des workflows. |
| 02/12 | Ajout de la connexion GitHub (OAuth2) et d'une route d'échange OIDC pour le mobile | Le web a déjà le bouton GitHub. Le mobile ne peut pas lire le cookie de session. | Deux tâches back de plus, la connexion GitHub au Final. |
| 09/12 | Mobile : Kotlin + Compose remplacé par Flutter | Même écran de connexion écrit dans les deux technologies : un seul langage à maîtriser, tests sans émulateur, hot reload ([selection-front-end.md](selection-front-end.md#révision-du-0912--passage-à-flutter)) | Environ 2 jours pour refaire le premier écran. Plugins tiers à suivre dans SEC-DEPS. iOS devient possible sans réécriture. |
| 09/12 | Services et historique mobile ramenés au MVP | La bascule vers Flutter a accéléré le mobile : tous les écrans sont finis sur le faux serveur | Le mobile du MVP couvre connexion, inscription, workflows, historique, services et paramètres. Le branchement attend les routes du back. |
| 11/12 | `main` rouge du 11/12 au 12/12 (#147 à #152), miroir Epitech figé au 10/12 | Textes légaux changés côté web sans la copie mobile ; PR mergées malgré la CI rouge | Correction le 12/12 (#153). Relecture obligatoire rappelée : la CI doit être verte avant un merge. |
| 12/12 | Services du MVP : Météo, Discord, GitHub au lieu de GitHub, Gmail, Discord | Gmail demande une validation Google longue (portées sensibles) ; la Météo n'a pas besoin d'OAuth et suffit à montrer une condition ; GitHub apporte les webhooks | 3 services sur 5, A+R = 8 sur 10 : au-dessus du tiers demandé au MVP. Gmail, Calendar et Spotify au Final. |
| 12/12 | APK construit par `docker compose` et servi sur `/client.apk` (#154) | Exigence du sujet ; jusque-là l'APK n'était construit que par la CI | Premier build de 10 à 15 min (SDK Android). Chaque build signe avec une nouvelle clé de debug. |
| 12/12 | Jetons OAuth chiffrés au repos (#157, SEC-CRYPTO) | Feature prévue au MVP, donnée la plus sensible de la base | `docker compose up` exige `TOKEN_ENCRYPTION_KEY` : étape ajoutée au README. |
| 13/12 | Login Google sur mobile par navigateur et PKCE app ↔ serveur, au lieu d'AppAuth (#160) | Le serveur mène l'OIDC ([ADR-0010](adr/0010-login-oidc-web-et-mobile.md)) : l'app n'a besoin que d'ouvrir la page et de recevoir `area://` ([ADR-0013](adr/0013-client-mobile-flutter.md)) | Une dépendance plus légère ; limite du schéma `area://` documentée. |
| 13/12 | Limite d'essais de connexion et d'inscription avancée au MVP (#162, #164) | Revue à blanc du 13/12 : SEC-AUTH à 0 point sans elle | 10 essais par minute (login, token), 5 inscriptions par 15 min, 429 et `Retry-After` affichés par le web et le mobile. |
| 13/12 | Deux revues à blanc du MVP (12/12 et 13/12) | Mesurer l'écart aux critères avant la soutenance | Plan, features et risques mis à jour ci-dessus. Décision sur ENG-RETRY et ENG-TEMPLATES attendue avant le 18/12. |
| 14/12 | ENG-RETRY livré, avec le PoC #108 (worker tué en plein run) | Dernière feature à 0 ; la question d'architecture de Daniel n'avait pas de preuve | Retries dans la file Postgres, reprise du run, clé d'idempotence et dead letter rejouable ([ADR-0014](adr/0014-retry-reprise-et-idempotence.md)). Le PoC compare un worker naïf (68 effets en trop sur 200) et AREA (0). Plus aucune feature à 0. |
| 14/12 | ENG-TEMPLATES avancé jusqu'à une démo (#171) | Revue à blanc du 13/12 : feature à 0 point, défense individuelle faible pour son responsable | Export et import d'une AREA depuis le web, format versionné et documenté. La signature serveur contre une falsification volontaire passe au Final. Il ne reste qu'une feature à 0 (ENG-RETRY). |
