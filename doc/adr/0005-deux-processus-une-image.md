# ADR-0005 : Deux processus (api, worker) dans une seule image, migrations dans un service à part

- **Date** : 02/12/2026
- **Statut** : Acceptée, implémentée
- **Décidé par** : Marin

## Pourquoi un ADR
C'est la forme de déploiement du serveur : ce qui tourne, dans quel conteneur, et dans quel ordre au démarrage.

## Contexte
Le serveur doit exécuter les workflows même quand aucun client n'est ouvert, et le tout doit démarrer avec
`docker compose up`. L'api et le worker partagent le schéma, le catalogue des services et `recordOccurrence`.

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet |
|---|---|---|
| Un seul processus (HTTP + boucle du worker) | Un job lent ou un plantage du moteur coupe aussi l'API | On ne pourrait pas lancer plusieurs workers sans dupliquer l'API |
| Deux images, deux Dockerfiles | Le code partagé est copié dans les deux ; les versions peuvent diverger | Deux builds pour le même code |
| Migrations au démarrage de l'api | L'api et le worker démarrent en même temps : le worker peut tourner sur l'ancien schéma, et deux instances migrent en parallèle | Course au démarrage |
| **Une image, trois commandes** | `migrate` (s'arrête), puis `api` et `worker` | Choisie |

## Décision
- Une image `area-server`, avec trois points d'entrée : `dist/db/migrate.js`, `dist/api/main.js`, `dist/worker/main.js`.
- Dans `compose.yaml`, `api` et `worker` attendent `migrate: service_completed_successfully`.
- Les deux processus ne se parlent **que par la base** : aucune file, aucun appel réseau entre eux.

## Conséquences acceptées
- L'image contient le code des deux processus.
- Une migration qui échoue empêche tout le serveur de démarrer (fail fast), au lieu de démarrer sur un schéma incohérent.
- Une migration qui ajoute une colonne `NOT NULL` échoue sur une base de dev qui contient déjà des lignes. Le groupe repart alors d'une base vide (`docker compose down -v`), plutôt que d'inventer des valeurs (cas de la preuve RGPD, [ADR-0011](0011-comptes-locaux.md)).
