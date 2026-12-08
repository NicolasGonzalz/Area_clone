# ADR-0001 : Un workflow en un seul JSONB, la table `runs` comme file et historique

- **Date** : 30/11/2026
- **Statut** : Remplacée par [ADR-0002](0002-moteur-noeuds-et-file-jobs.md) le 01/12/2026
- **Décidé par** : le groupe, lors des documents de sélection

## Pourquoi un ADR
C'était le modèle de données du moteur de workflows, décrit dans [benchmark.md](../benchmark.md) et
[selection-persistence.md](../selection-persistence.md). Il a été abandonné avant d'écrire le code : la trace doit
rester pour expliquer pourquoi.

## Contexte
Le PoC persistance devait prouver deux garanties : une occurrence ne lance qu'une exécution, et un job n'est pris que
par un seul worker. Le modèle le plus simple pour ça :
- `workflows.definition` : tout le workflow (déclencheur, condition, réactions) dans une seule colonne JSONB ;
- `runs` : à la fois la file du worker (`status = 'pending'`) et l'historique affiché sur le mobile ;
- références entre étapes par position : `{{ 2.title }}`.

## Décision d'alors
Garder ce modèle : le moins de tables possible, et c'est celui que le PoC a mesuré.

## Pourquoi elle a été remplacée
En écrivant le schéma complet le 01/12/2026, quatre problèmes sont apparus :
1. **Le curseur de polling, l'abonnement webhook et les événements déjà vus appartiennent à un nœud précis.** Dans un JSONB, un nœud n'a pas d'identifiant que la base peut référencer : impossible de poser une clé étrangère ou un `UNIQUE (node_id, external_id)`.
2. **Les références par position sont fragiles.** Insérer une étape en position 2 décale les suivantes : `{{ 2.title }}` pointe alors, sans erreur, vers une autre étape.
3. **Modifier un workflow effaçait son historique**, puisque l'historique pointait vers des étapes réécrites.
4. **File et historique mélangés** : un job relancé ou interrompu se lit mal dans l'historique, et la règle « un job bloqué passe en échec » touche des lignes que le mobile affiche.
