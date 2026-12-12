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
| 04/01 → 22/01 | **Final** (dates provisoires) | Services restants, features (ENG-RETRY, SEC-AUTH, ENG-TEMPLATES), traductions et audits WCAG, README, post-mortem, soutenance. |

**Points de features avancés au MVP** : SEC-DEPS (1) + SEC-CRYPTO (2) + ENG-ADR (1) = 4 sur 11, au-dessus du tiers
demandé.

## Chemin critique

Les tâches dont un retard décale directement la démo MVP :

```
Contrat API v1 ──► Login local ──► Login web / mobile
Modèle de workflow ──► Clés {{ … }} ──► Exécution ──► Hooks ──► Démo MVP
Interface Service + Connexions OAuth2 ──► Services du MVP (GitHub, Gmail, Discord) ──► Démo MVP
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
| Routes du back utiles au mobile pas encore livrées (activation, historique, connexions aux services) | Écrans mobiles prêts mais non branchés au vrai serveur | Les écrans ont été écrits sur un faux serveur au format du contrat, qui sert maintenant aux tests. Chaque écran fonctionne dès que sa route existe, sans changement d'interface : la liste et l'activation des workflows marchent depuis le 12/12. |
| Webhook GitHub injoignable en local | Pas de déclencheur GitHub en démo | Tunnel (Cloudflare Tunnel) et vidéo de secours. |
| Applications Spotify et Google en mode test | Comptes à reconnecter, utilisateurs limités | Comptes de démo ajoutés à l'avance, reconnexion la veille. |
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
