# ADR-0003 : Les webhooks sont reçus par l'api et enregistrés par la fonction partagée du worker

- **Date** : 02/12/2026
- **Statut** : Acceptée, implémentée (12/12/2026) : `recordOccurrence` est appelée par le polling et par la route `POST /webhooks/github/{nodeId}` (`src/api/routes/webhooks.ts`).
- **Décidé par** : Marin et Daniel, lors du découpage Dev 1 / Dev 2

## Pourquoi un ADR
Le premier découpage du travail mettait la réception des webhooks dans le worker. Ça change quel processus est
exposé sur le réseau, et où vit la règle de dédup.

## Contexte
Recevoir un webhook, c'est recevoir une requête HTTP de GitHub. Seul le processus `api` a un serveur HTTP. Le worker
crée déjà des occurrences pour le polling (voir [ADR-0002](0002-moteur-noeuds-et-file-jobs.md)).

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet |
|---|---|---|
| Le worker ouvre son propre serveur HTTP | Deux ports à exposer, deux serveurs à sécuriser (taille de corps, erreurs, logs) | Double la surface d'attaque pour une seule route |
| L'api écrit sa propre insertion | Deux copies de la règle de dédup, une pour le polling et une pour les webhooks | Elles finiraient par diverger |
| **Route dans l'api + fonction partagée** | L'api vérifie la signature, puis appelle `recordOccurrence()` | Choisie |

## Décision
- **Dev 1 (api)** : la route `POST /webhooks/github/{nodeId}`. Elle vérifie la signature avec le secret de l'abonnement avant toute écriture (401 sinon, rien n'est écrit).
- **Dev 2 (worker)** : `recordOccurrence()` (`src/triggers/occurrences.ts`), appelée par le polling **et** par la route. Elle insère l'événement et crée le job dans la transaction de l'appelant (type `Executor`).
- Réponse 2xx même pour un doublon : un renvoi de GitHub n'est pas une erreur.

## Conséquences acceptées
- L'api importe du code du dossier worker : c'est possible parce que les deux processus viennent de la même image ([ADR-0005](0005-deux-processus-une-image.md)).
- Activer un workflow GitHub demande le module GitHub de Dev 2 (création du webhook chez GitHub) : c'est une dépendance entre les deux devs, à prévoir dans le planning.

## Révision du 12/12/2026 : implémentation
- **Qui l'a fait** : la route a finalement été écrite par Daniel avec le module GitHub, puisque la création du webhook, sa signature et le format des événements viennent du service.
- **Secret par nœud, chiffré** : chaque activation crée un webhook avec un secret neuf, gardé chiffré dans `webhook_subscriptions` comme les jetons OAuth (SEC-CRYPTO). Un dump de la base ne permet pas de fabriquer un envoi accepté.
- **Corps brut** : la route garde le corps en octets pour calculer la signature, puis le lit en JSON. Un JSON relu et réécrit ne donnerait pas la même signature.
- **Appels réseau hors transaction** : le webhook est créé chez GitHub avant la transaction d'activation, et supprimé si elle échoue. À la désactivation, il est supprimé après la transaction : un GitHub qui ne répond pas n'empêche jamais de désactiver.
- **Adresse publique** : `PUBLIC_API_URL`. Sans elle, un déclencheur webhook ne s'active pas (422 `trigger_not_supported`) au lieu de créer un webhook que GitHub ne pourrait jamais joindre.
- **Preuves** : `apps/server/test/webhooks.test.ts` (activation, signature, dédup, ping, désactivation, déconnexion, exécution par le moteur) et `apps/server/test/github.test.ts`.
