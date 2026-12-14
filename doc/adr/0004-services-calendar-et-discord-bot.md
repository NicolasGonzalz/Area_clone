# ADR-0004 : Google Calendar remplace Timer, Discord passe par un bot

- **Date** : 01/12/2026
- **Statut** : Acceptée. Faits : Discord (bot), Météo, et GitHub. Gmail, Google Calendar et Spotify : au Final.
- **Décidé par** : le groupe

## Pourquoi un ADR
La liste des services fixe la note de base (S, A + R) et le travail d'OAuth2 de toute l'équipe. Le premier choix
ne respectait pas une règle du sujet.

## Contexte
Liste de départ : GitHub, Gmail, Spotify, Discord (webhook entrant), Timer, Météo. Le sujet exige qu'**un service
offre au moins une Action et une REAction**, et précise que les éléments ajoutés juste pour le compte ne valent rien.
Vérification faite : Discord n'avait pas d'Action, Timer et Météo pas de REAction. Seuls 3 services sur 5 exigés
étaient valides, et A + R = 10, le minimum exact.

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet |
|---|---|---|
| Ajouter des REActions artificielles à Timer (`delay`) | Le moteur devrait mettre un run en pause puis le reprendre | Aucune tâche réelle dans un service, et une pause de run complique tout le moteur |
| Remplacer Timer par Notion, Todoist ou Trello | Une nouvelle application OAuth2 à créer et à faire valider | Plus de travail que Calendar pour le même résultat |
| **Google Calendar** | Action « un événement commence bientôt », REAction « créer un événement » | Choisie : même application Google que Gmail |
| Discord par webhook entrant | Poster dans un salon, mais rien lire | Pas d'Action possible |
| **Discord par bot** | Le bot lit un salon (Action) et y poste (REAction) | Choisie |

## Décision
6 services : GitHub (webhook), Gmail, Google Calendar, Spotify, Discord (bot), Météo (clé API). A = 7, R = 6.

Révision du 08/12/2026 : l'action Météo prévue (`weather_condition`) est découpée en `rain_tomorrow` et `temp_above`, donc A = 8, R = 6. Voir [schema-db.md](../schema-db.md), section 7.

Révision du 12/12/2026 : services du MVP = Météo, Discord, GitHub (au lieu de GitHub, Gmail, Discord). Gmail demande une validation Google longue (portées sensibles) ; la Météo suffit à montrer une condition ; GitHub apporte les webhooks. Implémenté au 13/12 : S = 3 dont 2 en OAuth2 (Discord, GitHub), A = 5, R = 3. Gmail, Google Calendar et Spotify restent prévus pour le Final, avec la décision ci-dessus. Voir [planning.md](../planning.md).

## Conséquences acceptées
- Calendar est une connexion distincte de Gmail (`service = 'google_calendar'`), conforme à la règle « un compte par service ».
- Le jeton du bot Discord est global (variable d'environnement), jamais en base.
- **Risque de sécurité à traiter** : le bot est présent sur les serveurs de tous les utilisateurs. À l'enregistrement d'un workflow, l'api doit vérifier que le salon appartient au serveur Discord de l'utilisateur. Sinon, on pourrait lire ou poster chez quelqu'un d'autre. Précisé le 08/12/2026 : `channel_id` ne peut pas contenir de référence `{{ }}`, et le worker refait la vérification avant chaque appel (voir [schema-db.md](../schema-db.md), section 6).
- Le bot ignore ses propres messages, sinon un workflow « message → poster un message » boucle.

## Révision du 14/12/2026 : état des intégrations
- **Fait** : Discord par un bot unique (`new_message` par polling, `send_message`), avec la vérification que chaque salon
  est sur le serveur de l'utilisateur (#128) ; Météo (`rain_tomorrow`, `temp_above`, `get_weather`) ; GitHub, qui n'était
  pas dans cet ADR mais dans la liste de départ (`new_issue` et `new_push` par webhook, `create_issue`).
- **Reporté au Final** (décision du 02/12, [planning.md](../planning.md)) : Gmail, Google Calendar et Spotify. Le
  catalogue compte aujourd'hui S = 3 (dont 2 en OAuth2) et A + R = 8 ; la cible du Final reste celle de
  [product-scope.md](../product-scope.md).
