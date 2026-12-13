# Audit d'accessibilité

Cible : **WCAG 2.2 niveau AA**, exigé par le sujet sur les deux clients. Ce rapport dit ce qui a été mesuré, avec
quel outil, sur quels écrans, ce qui a été corrigé et ce qui reste.

## Client web

Audit du 11/12/2026, rejoué le 13/12/2026 sur le front entièrement branché au vrai serveur (contrat 0.7.0) :
connexion, inscription, `/me`, catalogue, services connectés, workflows et historique des exécutions.

### Méthode

| Moyen | Version | Ce qu'il vérifie |
|---|---|---|
| axe-core, lancé dans Chromium par Playwright | axe-core 4.14.1, Playwright 1.65.2 | Règles automatiques WCAG 2.0 à 2.2, A et AA (tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) |
| Contrôles ajoutés au même script | | Un seul `h1`, un `<main>`, titre d'onglet traduit, `<html lang>`, aucun défilement horizontal |
| Parcours clavier scripté | Playwright 1.65.2 | Créer une AREA complète sans souris, en français et en anglais ; lien d'évitement, interrupteurs, onglets, boîte de dialogue, thème |
| Contraste mesuré à la main | | Les textes du canvas du builder, qu'axe ne sait pas mesurer (texte posé sur le dessin du canvas) |
| Lecture du code | | Focus visible, `outline: none` remplacés, `autocomplete`, animations, `tabIndex` positifs |

Chaque écran est passé dans 5 variantes : français en thème clair et anglais en thème sombre sur ordinateur
(1440 px), les mêmes sur téléphone (375 px), et français en thème sombre à 320 px (critère 1.4.10, équivalent
d'un zoom à 400 %).

**Rejouer l'audit.** Lancer le serveur (`WEB_URL=http://localhost:5173 docker compose up postgres migrate mailpit api`)
et le front (`npm run dev`), puis dans `apps/web` :

```bash
npm run a11y:axe        # tableau ci-dessous
npm run a11y:keyboard   # parcours clavier
```

Les scripts sont dans [apps/web/scripts/a11y/](../apps/web/scripts/a11y/). Ils créent un vrai compte et le
confirment avec le mail reçu dans Mailpit. Chaque lancement enregistre son résultat complet dans
[apps/web/scripts/a11y/results/](../apps/web/scripts/a11y/results/) :

- [axe.md](../apps/web/scripts/a11y/results/axe.md) : le tableau axe-core, écran par écran et variante par variante ;
- [keyboard.md](../apps/web/scripts/a11y/results/keyboard.md) : chaque étape du parcours au clavier.

### Résultats axe : 123 contrôles, 108 sans aucun problème

`0` : aucune violation axe, un seul `h1`, un `<main>`, titre et langue corrects, pas de défilement horizontal.
Le menu ouvert n'existe que sur téléphone.

| Écran | fr, clair, 1440 px | en, sombre, 1440 px | fr, clair, 375 px | en, sombre, 375 px | fr, sombre, 320 px |
|---|---|---|---|---|---|
| connexion | 0 | 0 | 0 | 0 | 0 |
| connexion, erreur | 0 | 0 | 0 | 0 | 0 |
| inscription | 0 | 0 | 0 | 0 | 0 |
| inscription, erreurs | 0 | 0 | 0 | 0 | 0 |
| confirmation, lien invalide | 0 | 0 | 0 | 0 | 0 |
| retour Google, erreur | 0 | 0 | 0 | 0 | 0 |
| mentions légales | 0 | 0 | 0 | 0 | 0 |
| confidentialité | 0 | 0 | 0 | 0 | 0 |
| conditions | 0 | 0 | 0 | 0 | 0 |
| page 404 | 0 | 0 | 0 | 0 | 0 |
| Mes AREA | 0 | 0 | 0 | 0 | 0 |
| Historique | 0 | 0 | 0 | 0 | 0 |
| Services | 0 | 0 | 0 | 0 | 0 |
| Paramètres, compte | 0 | 0 | 0 | 0 | 0 |
| Paramètres, apparence | 0 | 0 | 0 | 0 | 0 |
| Paramètres, confidentialité | 0 | 0 | 0 | 0 | 0 |
| Paramètres, suppression | 0 | 0 | 0 | 0 | 0 |
| builder, choix du déclencheur | 0 | 0 | 0 | 0 | 0 |
| builder, actions d’un service | 0 | 0 | 0 | 0 | 0 |
| builder, points à corriger | 0 | 0 | 0 | 0 | 0 |
| builder, déclencheur | target-size (12) | target-size (12) | target-size (20) | target-size (20) | target-size (21) |
| builder, réaction | target-size (12) | target-size (12) | target-size (20) | target-size (20) | target-size (21) |
| builder, condition | target-size (12) | target-size (12) | target-size (20) | target-size (20) | target-size (21) |
| builder, suppression | 0 | 0 | 0 | 0 | 0 |
| Mes AREA, menu ouvert | - | - | 0 | 0 | 0 |

Les 15 contrôles restants sont tous la même règle, `target-size` (critère 2.5.8, cibles d'au moins 24 × 24 px),
sur les petits boutons ◀ ▶ ✕ des étapes du canvas, présents dès qu'une AREA enregistrée est ouverte. Le 11/12,
« builder, déclencheur » était compté à 0 par erreur : le script auditait une autre page. Corrigé le 13/12. Voir
« Non corrigé ».

### Clavier

Tous les contrôles passent (`npm run a11y:keyboard`).

| Contrôle | Résultat |
|---|---|
| Créer une AREA au clavier seul : déclencheur Météo, condition « probabilité > 70 », réaction OUI et réaction NON sur Discord, enregistrement, en 35 étapes (Tab, Entrée, flèches) | OK en français et en anglais |
| Insérer `{{ trigger.probability }}` dans un champ avec le clavier | OK |
| Après chaque choix dans le panneau du builder, le focus reste dans le panneau | OK |
| Après la première sauvegarde : « AREA enregistrée » annoncé, focus sur « Enregistrer » | OK |
| 1er Tab sur une page connectée : lien « Aller au contenu », Entrée place le focus sur le contenu | OK |
| Activer ou désactiver une AREA avec Espace | OK |
| Onglets des Paramètres avec les flèches | OK |
| Boîte de dialogue « Supprimer mon compte » : prend le focus, le garde, Échap la ferme et rend le focus au bouton | OK |
| Choix du thème avec les flèches puis Espace | OK |

Le focus est visible partout : une règle globale (`:focus-visible`, contour de 3 px) et des styles propres aux
onglets et aux listes déroulantes. Aucun `tabIndex` positif.

### Contraste

axe mesure le contraste de tous les textes sauf ceux du canvas du builder. Ceux-ci ont été mesurés dans le
navigateur avec les couleurs réelles (seuil AA : 4,5:1).

| Texte du canvas | Thème clair | Thème sombre |
|---|---|---|
| Type et clé de l'étape (« Réaction · node_2 ») | 5,78:1 | 7,38:1 |
| Type et clé de la condition | 6,73:1 | 9,23:1 |
| Nom de l'action | 18,58:1 | 14,31:1 |
| Nom du service | 5,78:1 | 7,38:1 |
| Libellés OUI / NON des branches | 5,28:1 | 9,89:1 |

Les états (AREA active ou en pause, exécution réussie ou échouée, service connecté ou révoqué) sont toujours
écrits en texte, jamais donnés par la seule couleur.

### Corrigé pendant l'audit

| Critère WCAG | Problème | Écran | Correction |
|---|---|---|---|
| 2.4.3 Parcours du focus | Après un choix dans le panneau (service, action, ajout ou suppression d'une étape), le focus retombait en haut de la page | Builder | Le focus va sur le titre du nouveau contenu du panneau ; une étape ajoutée est sélectionnée tout de suite (`hooks/useFocusOnChange.ts`, `NodePicker.tsx`, `Panel.tsx`) |
| 2.4.3 et 4.1.3 Messages d'état | Après la première sauvegarde, la page passe à l'adresse de l'AREA : focus perdu et « AREA enregistrée » jamais lu | Builder | Focus rendu à « Enregistrer », annonce faite une fois la page affichée (`BuilderEditor.tsx`) |
| 2.4.3 Parcours du focus | Chaque lien dessiné entre deux étapes était un arrêt de tabulation, avec un nom technique en anglais (« Edge from trigger to node_1 ») | Builder | Liens retirés du parcours clavier et masqués aux lecteurs d'écran (`FlowCanvas.tsx`, `layout.ts`) |
| 2.4.3 Parcours du focus | Chaque étape demandait deux Tab (son cadre, puis son bouton) | Builder | Un seul arrêt par étape (`FlowCanvas.tsx`) |
| 1.3.1 Information et relations | La branche d'une réaction (OUI ou NON) n'était donnée que par sa position | Builder | La branche est dans le nom : « Réaction · node_2 · OUI » (`StepNode.tsx`, `layout.ts`) |
| 2.5.8 Taille des cibles | Les boutons ◀ ▶ ✕ des étapes descendent à 16 × 14 px quand le canvas dézoome | Builder | Les mêmes actions en taille normale dans le panneau de l'étape (`StepActions.tsx`) |
| 2.4.1 Contourner des blocs | Pas de moyen de sauter le menu | Pages connectées | Lien « Aller au contenu » en premier (`AppShell.tsx`) |
| 4.1.2 Nom, rôle et valeur | Sans champ choisi, les boutons de valeurs s'appelaient « Insérer trigger.city dans « » » | Builder | « Insérer trigger.city » tant qu'aucun champ n'est choisi (`ValueChips.tsx`) |

### Non corrigé

| Critère WCAG | Problème | Écran | Pourquoi | Contournement |
|---|---|---|---|---|
| 2.5.8 Taille des cibles | axe signale les boutons ◀ ▶ ✕ du canvas, plus petits que 24 px quand l'AREA a beaucoup d'étapes | Builder | Le canvas dézoome pour tout afficher. Le critère prévoit une exception quand la même action existe avec une cible assez grande sur la page, ce qui est le cas | « Déplacer avant », « Déplacer après » et « Supprimer l'étape » en taille normale dans le panneau |
| Lisibilité (pas un échec AA) | Sur une AREA longue, le texte des étapes devient petit au zoom par défaut | Builder | Même cause | Panneau en taille normale pour l'étape sélectionnée, boutons Zoomer / Dézoomer utilisables au clavier, zoom du navigateur |
| 3.3.2 Étiquettes | Les champs des étapes s'appellent comme la clé technique (`city`, `channel_id`) | Builder | Le contrat ne donne pas encore de libellé traduit par paramètre | Description de l'action affichée au-dessus des champs ; demandé à l'équipe serveur |
| Non vérifié | Test avec un vrai lecteur d'écran (NVDA, Orca, VoiceOver) | Connexion, builder | Pas fait pendant cet audit | L'arbre d'accessibilité lu par Playwright donne des noms complets ; à faire avant la soutenance finale |
| Non vérifié | Lighthouse | Tous | Pas lancé : axe couvre les mêmes règles automatiques | |
| Remarque | React Flow laisse deux éléments sans nom dans l'arbre d'accessibilité (les dessins des liens) et un `aria-label` sur une `div` sans rôle (les boutons de zoom), signalés « à vérifier » par axe | Builder | Interne à la bibliothèque | Sans effet sur le parcours clavier ; les boutons de zoom ont chacun un nom traduit |

## Client mobile

À compléter par le responsable du client mobile, avec la même méthode : outils et versions, écrans audités,
corrigé, non corrigé.
