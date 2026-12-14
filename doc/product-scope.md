# Périmètre produit et usage réel

## Pour qui

**Nous-mêmes** : une équipe de 4 étudiants qui mène des projets en groupe à côté de sa vie perso.

Nous avons choisi des services que nous utilisons tous les jours. Ce sont donc les cas que nous testerons le plus
souvent, et ceux que nous savons défendre : chaque automatisation ci-dessous répond à un problème que nous avons
vraiment eu.

| Problème vécu | Ce qu'il coûte aujourd'hui |
|---|---|
| Une issue « bug » est ouverte sur GitHub et personne ne la voit avant la réunion suivante. | Le bug reste ouvert plusieurs jours. Quelqu'un doit surveiller GitHub à la main. |
| Les infos importantes arrivent par mail, mais l'équipe se parle sur Discord. | Il faut recopier les mails dans Discord, ou on les rate. |
| On arrive en retard ou trempé à une réunion parce qu'on n'a pas regardé la météo. | Un oubli bête, chaque semaine. |
| Les rendez-vous décidés sur Discord ne finissent pas dans l'agenda. | On les oublie. |
| Chacun aime des morceaux de son côté, et la playlist commune du groupe ne bouge jamais. | La playlist est mise à jour à la main, donc jamais. |

## Les services

| Service | Pourquoi nous l'utilisons | Auth | Action (détectée) | REAction (effectuée) |
|---|---|---|---|---|
| GitHub | Code et suivi des tâches du projet | OAuth2 | `new_issue`, `new_push` (webhook) | `create_issue` |
| Gmail | Mails de l'école, des encadrants, des services | OAuth2 Google | `new_mail` | `send_mail` |
| Google Calendar | Réunions, soutenances, rendus | OAuth2 Google, connexion séparée de Gmail | `event_starting_soon` | `create_event` |
| Discord | Canal de discussion de l'équipe | Bot invité par OAuth2 | `new_message` | `send_message` |
| Spotify | Musique perso et playlist commune | OAuth2 | `track_liked` | `add_to_playlist` |
| Météo (OpenWeather) | Savoir s'il faut prévoir un trajet ou un parapluie | Clé API serveur | `rain_tomorrow`, `temp_above` | `get_weather` (fournit des données) |

Gmail et Calendar sont deux connexions séparées, même si elles passent par Google : chacune ne demande que les droits
dont elle a besoin. Un utilisateur peut relier son agenda sans donner l'accès à ses mails.

Le détail technique (détection, déduplication, jetons) est dans [schema-db.md](schema-db.md), section 7.

## Le compte

Cible du Final, et état au 14/12/2026 (Gmail, Calendar et Spotify sont prévus au Final, voir [planning.md](planning.md)) :

| Exigence (4 membres) | Minimum | Cible (Final) | Fait au 14/12 |
|---|---|---|---|
| Services S | ≥ 5 | **6** | 3 (GitHub, Discord, Météo) |
| … dont avec accès accordé par OAuth2 | ≥ moitié (3) | **5** (GitHub, Gmail, Calendar, Spotify, Discord) | 2 (GitHub, Discord) |
| Actions + REActions | ≥ 10 | **14** (8 + 6) | 8 (5 + 3) |

**Réserve assumée sur `get_weather`.** Le sujet définit une REAction comme une tâche effectuée *dans* le service. Lire
la météo n'agit sur rien : c'est un nœud qui **fournit des données** aux nœuds suivants (`temp`, `description`,
`humidity`). Nous ne le comptons donc pas comme REAction au sens strict. Sans lui, A + R = 13, toujours au-dessus du
minimum. De même, Discord passe par l'invitation d'un bot : c'est bien un consentement OAuth2, mais le bot agit avec
son propre jeton. Sans Discord, nous restons à 4 services OAuth2 sur 6.

## Les AREA simples

Une par service, chacune liée à un problème du tableau du début.

| # | Quand… (Action) | Alors… (REAction) | Pour quoi faire |
|---|---|---|---|
| 1 | Une issue est ouverte sur notre dépôt (GitHub `new_issue`) | Message dans le canal `#projet` (Discord `send_message`) | Plus besoin de surveiller GitHub. |
| 2 | Un push arrive sur `main` (GitHub `new_push`) | Message dans `#projet` avec l'auteur et le message de commit | Toute l'équipe sait que `main` a bougé et peut faire `git pull`. |
| 3 | Un mail arrive d'un encadrant (Gmail `new_mail`, filtre sur l'expéditeur) | Message dans `#projet` avec le sujet | L'info arrive là où l'équipe se parle. |
| 4 | Une réunion commence dans 30 min (Calendar `event_starting_soon`) | Message dans `#projet` avec le titre et le lien | Rappel commun, sans que chacun règle son alarme. |
| 5 | Un message contient `!rdv` dans `#projet` (Discord `new_message`) | Événement créé dans l'agenda (Calendar `create_event`) | Les rendez-vous décidés sur Discord ne se perdent plus. |
| 6 | Il va pleuvoir demain (Météo `rain_tomorrow`) | Mail de rappel le soir (Gmail `send_mail`) | Prévoir le trajet la veille. |
| 7 | Un membre aime un morceau (Spotify `track_liked`) | Ajout à la playlist commune (Spotify `add_to_playlist`) | La playlist du groupe se remplit toute seule. |

## Workflow de démo 1 : un bug est signalé

C'est le workflow principal de la démo. Il répond au premier problème du tableau, et il contient un trigger, une
condition et **4 réactions** dans la branche principale.

```
GitHub new_issue (dépôt du projet)
  └─ condition : {{ trigger.labels }} contient "bug"
       ├─ oui ─► 1. Discord send_message   #projet : « 🐞 Bug : {{ trigger.title }} — {{ trigger.url }} »
       │         2. Gmail   send_mail      à l'adresse de garde configurée : sujet « [Bug] {{ trigger.title }} »
       │         3. Calendar create_event  « Corriger : {{ trigger.title }} », demain 10 h, 1 h
       │         4. GitHub  create_issue   dans le dépôt QA : « Vérifier le correctif de #{{ trigger.number }} »
       └─ non ─► Discord send_message      #projet : « Nouvelle issue : {{ trigger.title }} »
```

| Nœud | Clés publiées (utilisables par les nœuds suivants) |
|---|---|
| `trigger` (GitHub `new_issue`) | `number`, `title`, `url`, `labels`, `author` |
| Discord `send_message` | `message_id` |
| Gmail `send_mail` | `message_id` |
| Calendar `create_event` | `event_id`, `event_url` |
| GitHub `create_issue` | `number`, `url` |

Ce que ça fait gagner : le bug est vu dans la minute, la personne de garde est prévenue, le créneau de correction
est réservé et la vérification est déjà tracée, sans que personne n'ouvre GitHub.

Choix à noter :

- Le mail part vers une **adresse configurée dans le nœud**, et pas vers l'auteur de l'issue : GitHub ne fournit pas
  toujours l'adresse mail d'un compte.
- « Demain 10 h » est un réglage du nœud Calendar (heure de début relative), pas une expression calculée : la
  substitution `{{ … }}` remplace des données et n'évalue jamais de code.

## Workflow de démo 2 : réunion et météo

Il montre `get_weather` dans son vrai rôle : un nœud qui fournit des données à une condition.

```
Calendar event_starting_soon (dans 30 min)
  └─ Météo get_weather (ville configurée)                 publie temp, description, humidity
       └─ condition : {{ node_1.description }} contient "rain"
            ├─ oui ─► 1. Gmail    send_mail      « Pluie prévue ({{ node_1.temp }} °C) pour {{ trigger.title }} »
            │         2. Discord  send_message   #projet : « Il pleut, prévoyez 10 min de plus »
            │         3. Calendar create_event   « Trajet » de 20 min avant {{ trigger.title }}
            └─ non ─► Discord send_message       #projet : « {{ trigger.title }} dans 30 min »
```

## Ce que nous n'avons pas retenu

| Service | Pourquoi pas |
|---|---|
| Slack | Notre équipe communique sur Discord. Nous ne le testerions pas au quotidien. |
| Notion, Trello | Notre suivi de tâches est dans GitHub Projects. Un second outil ferait doublon. |
| X (Twitter) | API payante pour lire des messages. Aucun usage réel dans l'équipe. |
| Outlook | Nos mails passent par Gmail. Le chiffrement des jetons et le polling seraient les mêmes, sans usage en plus. |

## Limites connues

- **Webhook GitHub** : GitHub doit joindre notre serveur depuis Internet. En local, il faut un tunnel (par exemple
  Cloudflare Tunnel). Sans tunnel, les déclencheurs GitHub ne fonctionnent pas.
- **Applications en mode test** : Spotify n'accepte que des utilisateurs ajoutés à la main. Chez Google, une
  application en mode test voit ses refresh tokens expirer après 7 jours. Il faudra reconnecter les comptes avant la
  soutenance.
- **Discord** : le bot doit être invité sur le serveur, et la lecture du contenu des messages doit être activée
  dans le portail développeur.
- **Services tiers instables** : chaque démo aura un enregistrement vidéo de secours, comme le demande le sujet.
