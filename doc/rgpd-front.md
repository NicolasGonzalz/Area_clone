# RGPD : choix du client web

Ce document justifie ce que le client web fait, et ne fait pas, avec les données personnelles. Le stockage,
le chiffrement des tokens, la suppression et l'export des comptes relèvent du serveur et seront documentés
avec lui. SEC-GDPR ne fait pas partie de notre sélection : ce document couvre le minimum légal côté navigateur.

## Ce que le navigateur stocke

| Donnée | Où | Pourquoi | Consentement |
|---|---|---|---|
| Langue choisie (`area.lang`) | `localStorage` | Garder fr ou en d'une visite à l'autre | Non requis : préférence demandée par l'utilisateur, aucune donnée personnelle |
| Thème choisi (`area.theme`) | `localStorage` | Garder le thème système, clair ou sombre d'une visite à l'autre | Non requis : préférence demandée par l'utilisateur, aucune donnée personnelle |
| Session (`area_session`) | Cookie posé par le serveur : `HttpOnly`, `Secure`, `SameSite=Lax` | Rester connecté | Non requis : strictement nécessaire au service |

Le cookie de session est illisible pour le JavaScript de la page (`HttpOnly`) : le front ne voit jamais le jeton.
Le serveur l'efface à la déconnexion.

Aucun token de session ni token OAuth d'un service n'est mis dans `localStorage` ou `sessionStorage`.

## Pas de bandeau cookies

Le client web n'utilise aucun outil d'analytics, aucun pixel publicitaire et aucun traceur tiers. Les seuls
stockages sont strictement nécessaires (tableau ci-dessus), et sont exemptés de consentement selon la CNIL.
Un bandeau ne serait donc pas justifié.

Si l'équipe ajoute un jour un outil de mesure d'audience, il faudra un bandeau avec « Refuser » aussi visible
qu'« Accepter », une page politique cookies, et la mise à jour de ce document.

## Aucune requête vers un tiers au chargement

Les polices Inter et Space Grotesk étaient chargées depuis Google Fonts. Chaque visite envoyait l'adresse IP
du visiteur à Google sans base légale, ce que le tribunal régional de Munich a jugé contraire au RGPD
(LG München I, 20 janvier 2022, 3 O 17493/20).

Elles sont maintenant servies avec le build par `@fontsource/inter` et `@fontsource/space-grotesk`
(licence OFL). Le chargement de la page ne contacte plus aucun domaine extérieur à AREA, ce qui facilite aussi
une `Content-Security-Policy` stricte.

Vérification : ouvrir l'onglet Réseau des DevTools, recharger la page de connexion, filtrer sur les domaines
tiers. Aucune requête ne doit apparaître.

## Données saisies

- Connexion et inscription : adresse email et mot de passe, rien d'autre.
- Le mot de passe n'est jamais affiché dans la console ni conservé par le front.
- Connexion avec Google : le front redirige vers le serveur, qui gère le flux. Le front ne voit ni le `code`
  ni les tokens du fournisseur.

## Pages légales et consentement

Faites côté web, en français et en anglais, liées depuis le pied de page de toutes les pages :

- **Mentions légales** (`/legal-notice`), **Confidentialité** (`/privacy`), **Conditions d'utilisation** (`/terms`).
  Les textes sont dans `apps/web/src/shared/legal/` (`fr.json`, `en.json`), source unique reprise par le client
  mobile.
- À l'inscription, une case **non cochée par défaut** pour accepter les conditions et la politique de
  confidentialité. Sans elle, le formulaire refuse l'envoi. Le choix est envoyé au serveur (`accepted_terms`)
  pour qu'il garde une trace du consentement.

## Suppression du compte

Paramètres, onglet Confidentialité, « Supprimer mon compte », puis confirmation dans une boîte de dialogue. Le
front appelle `DELETE /me` et revient à la page de connexion. Le serveur efface tout : workflows, historique,
connexions aux services avec leurs jetons, et sessions sur tous les appareils ; il retire aussi les webhooks
créés chez GitHub. Les autorisations données chez les services eux-mêmes (bot Discord sur un serveur,
application autorisée sur GitHub) restent visibles dans leurs réglages, mais AREA ne garde plus aucun jeton pour
s'en servir.

## À faire avant une mise en ligne publique

- Compléter l'hébergeur et un vrai moyen de contact dans les mentions légales.
- Vérifier avec le back que la politique de confidentialité dit vrai : mot de passe jamais stocké en clair,
  tokens chiffrés (SEC-CRYPTO), effacement des données à la suppression du compte, et préciser que les
  autorisations données chez les services sont à retirer dans leurs propres réglages. Les droits annoncés
  (accès, copie des données) doivent pouvoir être exercés.
- Avant de connecter un service, afficher ce qu'AREA pourra faire avec cet accès.
