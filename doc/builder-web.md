# Builder de workflows (client web)

Le builder est l'écran où l'on construit une AREA : un déclencheur, des réactions, et au plus une condition avec
une branche OUI et une branche NON. C'est le seul endroit du projet où l'on crée et modifie les nœuds et le
passage des données entre eux (`{{ trigger.city }}`). Le client mobile liste et active les AREA, il ne les
construit pas.

Le code est dans [apps/web/src/features/builder/](../apps/web/src/features/builder/). Ce document répond à la
question d'architecture d'Evans ([questions-architecture.md](questions-architecture.md)) : sous quelle forme faire
le builder pour qu'il reste utilisable au clavier et avec un lecteur d'écran (WCAG AA), mapping `{{ … }}` compris.

## Ce que le sujet impose, et où c'est garanti

| Règle du sujet | Où c'est tenu dans le code |
|---|---|
| Un seul déclencheur, toujours en premier | `Draft.trigger` est un champ unique ([draft.ts](../apps/web/src/features/builder/model/draft.ts)), placé en tête par [layout.ts](../apps/web/src/features/builder/model/layout.ts) |
| Des réactions enchaînées | `Draft.steps`, une liste ordonnée |
| Au plus une condition, avec deux branches | `Draft.condition` est unique ; l'action `addCondition` ne fait rien s'il y en a déjà une ([reducer.ts](../apps/web/src/features/builder/model/reducer.ts)) |
| Pas de condition dans une branche | Le bouton « Condition » n'est proposé que pour la chaîne principale ([NodePicker.tsx](../apps/web/src/features/builder/components/NodePicker.tsx)) ; une branche ne contient que des réactions |
| Les branches ne se rejoignent pas | Chaque branche se termine par son propre bouton « + », aucun lien ne revient vers la chaîne |
| Pas de maximum de réactions | Aucune limite dans le modèle ; le test du builder crée une AREA avec 5 réactions |

Le serveur reste juge de la validité : il revérifie tout à l'enregistrement. Le builder aide à faire juste et
affiche clairement ce que le serveur refuse.

## Pourquoi un canvas en nœuds

Deux formes étaient possibles : une **liste d'étapes** (formulaire vertical) ou un **canvas** de nœuds reliés,
comme n8n ou Zapier.

Une AREA n'est pas une simple liste : la condition coupe le workflow en deux branches. Dans une liste, il faut
imbriquer ou indenter les deux branches, et l'utilisateur doit reconstruire la forme dans sa tête. Sur un canvas,
on voit directement le déclencheur, la chaîne, la condition et ses deux sorties.

Le risque d'un canvas, c'est l'accessibilité : un glisser-déposer libre se fait mal au clavier, et un lecteur
d'écran ne « voit » pas un dessin. On a donc gardé le canvas pour **voir** et utilisé des boutons et un panneau
pour **agir** :

- **Pas de glisser-déposer.** La position des nœuds est calculée à partir de la structure
  ([layout.ts](../apps/web/src/features/builder/model/layout.ts)), elle n'a pas de sens propre. Déplacer une
  réaction se fait avec des boutons « avant » / « après ».
- **Chaque nœud est un bouton.** On le sélectionne avec Entrée ou Espace, comme n'importe quel bouton.
- **Un panneau à droite** affiche l'étape sélectionnée en taille normale : ses paramètres, les valeurs
  disponibles et ses actions. C'est là que se fait tout le travail.
- **L'ordre du clavier suit l'ordre logique** du workflow : déclencheur, chaîne principale, condition, branche
  OUI, branche NON, puis le panneau.

Bibliothèques : [React Flow](https://reactflow.dev) (`@xyflow/react`) dessine le canvas (zoom, liens, placement),
React Aria fournit les boutons, champs et listes accessibles. Le choix de la stack est justifié dans
[selection-front-end.md](selection-front-end.md).

## Organisation du code

Le modèle est séparé de l'affichage et testé sans interface ([model.test.ts](../apps/web/src/features/builder/model/model.test.ts)).

| Fichier | Rôle |
|---|---|
| `model/draft.ts` | Le brouillon d'une AREA (`Draft`), conversion depuis et vers le format de l'API |
| `model/reducer.ts` | Toutes les modifications : choisir le déclencheur, ajouter, déplacer, supprimer une réaction, ajouter la condition, changer un paramètre |
| `model/references.ts` | Les valeurs `{{ … }}` disponibles à chaque endroit du workflow |
| `model/validate.ts` | Les points à corriger avant d'enregistrer |
| `model/serverIssues.ts` | Rattache les erreurs 422 du serveur à la bonne étape et au bon champ |
| `model/layout.ts` | Transforme le brouillon en nœuds et liens pour React Flow |
| `components/FlowCanvas.tsx` et `components/nodes/` | Le canvas et ses trois types de nœuds (étape, condition, « + ») |
| `components/Panel.tsx`, `NodePicker.tsx`, `NodeForm.tsx`, `ConditionForm.tsx`, `ValueChips.tsx` | Le panneau : choix d'un service, paramètres, valeurs à insérer |
| `hooks/useStepActions.ts` | Déplacer et supprimer une étape, avec l'annonce correspondante |
| `hooks/useFocusOnChange.ts` | Garde le focus au bon endroit quand le panneau change |
| `hooks/useUnsavedChanges.ts` | Prévient avant de quitter la page avec des modifications non enregistrées |

Chaque étape a un identifiant stable (`trigger`, `node_1`, `node_2`…), donné à sa création et jamais recalculé.
Déplacer une réaction ne change donc pas son nom, ni les `{{ node_2.… }}` qui la citent.

## Le passage des données entre étapes : `{{ … }}`

Une réaction peut réutiliser ce qu'une étape précédente a produit. Exemple : « Pluie demain à
`{{ trigger.city }}` (`{{ trigger.probability }}` %) » envoie la ville et la probabilité fournies par le déclencheur
Météo.

**D'où viennent les clés.** Chaque type de nœud déclare ce qu'il produit dans le catalogue du serveur
(`/about.json`, champ `outputs`, avec une description en français et en anglais). Le builder ne propose que ces
clés. Aucune liste n'est écrite dans le front.

**Quelles valeurs sont proposées à quel endroit** ([references.ts](../apps/web/src/features/builder/model/references.ts)) :

| Étape configurée | Valeurs proposées |
|---|---|
| Déclencheur | aucune |
| Réaction de la chaîne principale | le déclencheur, et les réactions placées **avant** elle dans la chaîne |
| Condition | le déclencheur et toute la chaîne principale |
| Réaction d'une branche OUI ou NON | le déclencheur, toute la chaîne principale, et les réactions placées avant elle **dans sa branche** |

Jamais une étape placée après, ni une étape de l'autre branche : elle n'aurait pas encore été exécutée.

**Comment on insère une valeur.** On place le curseur dans un champ, puis on choisit une valeur dans « Valeurs
disponibles ». Le texte `{{ trigger.city }}` est ajouté à la fin du champ. Chaque bouton de valeur porte un nom
complet pour les lecteurs d'écran (« Insérer trigger.city dans « content » »), suivi de la description de la
valeur (« Ville »).
La saisie libre reste possible.

**Ce que le front vérifie.** Avant d'enregistrer, chaque `{{ … }}` est comparé aux valeurs disponibles à cet
endroit. Une clé inconnue, ou qui viendrait d'une étape placée après, devient un point à corriger sur la bonne
étape et le bon champ. Si le serveur refuse quand même (422), son erreur est rattachée à l'étape concernée.

**Ce que le front ne fait pas.** Il n'exécute ni ne remplace jamais les `{{ … }}` : pas d'`eval`, pas de moteur
de gabarits. Le remplacement par les vraies valeurs se fait côté serveur, au moment de l'exécution.

## Utilisation au clavier et avec un lecteur d'écran

- **Nom de chaque étape.** Le bouton d'une étape annonce son rôle, sa clé, sa branche, l'action et le service :
  « Réaction · node_2 · OUI, Envoyer un message, Discord ». La branche est dans le nom, pas seulement dans la
  position ou la couleur. L'étape sélectionnée est signalée (`aria-pressed`).
- **Ordre du clavier.** En-tête (retour, nom, supprimer, enregistrer), puis les étapes dans l'ordre du workflow,
  puis le panneau. Les liens dessinés entre les étapes sont masqués aux lecteurs d'écran : l'ordre et la branche
  sont déjà dans le nom des étapes.
- **Le focus ne se perd pas.** Quand le panneau change (choix d'un service, d'une action, ajout ou suppression
  d'une étape), le focus va sur le titre du nouveau contenu. Une étape ajoutée est sélectionnée tout de suite :
  son formulaire s'ouvre. Après la première sauvegarde, le focus revient sur « Enregistrer ».
- **Annonces.** Chaque action est annoncée dans une zone `role="status"` : « Envoyer un message ajouté dans OUI »,
  « node_2 déplacé après », « node_5 supprimé », « 2 points à corriger », « AREA enregistrée ».
- **Déplacer et supprimer.** Se fait dans le panneau de l'étape sélectionnée (« Déplacer avant », « Déplacer
  après », « Supprimer l'étape »), avec des boutons en taille normale. Les petits boutons ◀ ▶ ✕ qui étaient sur les
  étapes du canvas ont été retirés : quand le canvas dézoome, ils devenaient trop petits (critère WCAG 2.5.8).
- **Zoom et focus.** Le canvas ne dézoome pas sous 55 %, pour que chaque bouton fasse au moins 24 px. Une AREA
  longue peut donc dépasser du canvas : quand une étape reçoit le focus clavier, le canvas se recentre sur elle.

Vérifié par un script qui crée une AREA complète **au clavier seul** (déclencheur, condition, réaction OUI,
réaction NON, valeur `{{ trigger.probability }}`, enregistrement), en français puis en anglais :
`npm run a11y:keyboard` dans `apps/web`. Le détail de l'audit est dans [accessibility.md](accessibility.md).

## Validation et enregistrement

| Point à corriger | Quand |
|---|---|
| Nom manquant | l'AREA n'a pas de nom |
| Déclencheur manquant | aucun déclencheur choisi |
| Aucune réaction | ni dans la chaîne, ni dans les branches |
| Champ obligatoire vide | d'après le `required` du JSON Schema du catalogue |
| Valeur inconnue | un `{{ … }}` qui n'existe pas à cet endroit |
| Condition incomplète | valeur comparée non choisie, ou valeur attendue vide (sauf pour « existe ») |

Les points sont listés au-dessus du canvas et marqués « À corriger » sur l'étape concernée, après la première
tentative d'enregistrement. Une branche vide est permise : le contrat dit qu'elle signifie « ne rien faire ».

Pendant l'enregistrement, le bouton est désactivé (pas de double envoi). Un échec garde tout ce qui a été
construit. Quitter la page avec des modifications non enregistrées demande une confirmation.

## Limites connues

- **Supprimer une étape utilisée plus loin** ne prévient pas avant : la suppression se fait, puis les `{{ … }}`
  devenus invalides apparaissent comme points à corriger. Un avertissement avant suppression reste à faire.
- **Libellés des paramètres.** Les champs s'appellent comme la clé technique (`city`, `channel_id`) : le contrat
  ne donne pas encore de libellé traduit pour chaque paramètre. À ajouter côté serveur.
- **AREA longues.** Avec le zoom minimal de 55 %, une AREA longue ne tient pas en entier dans le canvas : on la
  parcourt en faisant glisser le canvas, ou au clavier (le canvas suit le focus).
- **Valeur absente à l'exécution.** Ce qui se passe quand une valeur manque au moment de l'exécution est décidé
  par le serveur et doit être documenté avec la sémantique d'échec (issue #69). Le builder n'affiche pas encore
  d'aide à ce sujet.
