# ADR-0010 : Login OIDC : retour choisi par le serveur, liaison au navigateur (web), PKCE et code d'échange (mobile)

- **Date** : 07/12/2026
- **Statut** : Acceptée. Schéma et contrat faits (#112) ; routes à coder (#21, #89).
- **Décidé par** : Marin, après relecture du groupe (Nicolas pour le mobile)

## Pourquoi un ADR
C'est la partie la plus exposée de l'authentification (SEC-AUTH), et le mobile ne peut pas utiliser le même
mécanisme que le web ([ADR-0009](0009-cookie-web-bearer-mobile.md)).

## Contexte
Login « Se connecter avec Google ». Au retour de Google, le web reçoit un cookie de session. Le mobile, lui, ne voit
pas les cookies du navigateur (Custom Tab) : il faut lui transmettre la session autrement, sans jamais mettre le jeton
dans une URL.

## Options étudiées

| Option | À quoi ressemblerait AREA | Pourquoi pas pour ce projet |
|---|---|---|
| Rediriger vers `area://callback?token=<session>` | Le jeton passe dans une URL : historique, logs, et toute app qui déclare le même schéma `area://` peut l'intercepter | Session volable |
| Le client donne son adresse de retour (`redirect_uri`) | Un lien piégé renvoie l'utilisateur, connecté, vers un site tiers | Redirection ouverte |
| L'app fait l'OIDC avec Google elle-même (AppAuth) et envoie l'`id_token` au serveur | Deux flux différents à maintenir, un client Google de plus, et la case « J'accepte les conditions » à gérer deux fois | Plus de code pour le même résultat |
| **Le serveur mène l'OIDC pour les deux clients** | Web : cookie de liaison. Mobile : PKCE app ↔ serveur, puis code à usage unique | Choisie |

## Décision
- **Adresse de retour choisie par le serveur** selon `client` (`web` ou `mobile`), jamais fournie par l'appelant.
- **État du login** dans `oauth_states` : `state` haché, PKCE vers Google, `nonce`, usage unique, durée de quelques minutes.
- **Web** : un cookie temporaire lie le login au navigateur qui l'a lancé. Un callback rejoué depuis un autre navigateur est refusé.
- **Mobile** : l'app envoie un `code_challenge`. Au retour, le serveur renvoie `area://auth/callback?code=…` (code à usage unique, expiration courte). L'app appelle `POST /auth/oidc/exchange { code, code_verifier }`. Un code intercepté ne sert à rien sans le `code_verifier`.
- **Pas de liaison automatique** : un login OIDC avec l'email d'un compte local existant est refusé (`email_taken`).
- **Connexion des services (OAuth2 GitHub, Gmail…) uniquement depuis le web** : le builder n'existe que sur le web, et le mobile ne fait que consulter.

## Conséquences acceptées
- Une route et deux tables de plus (`oauth_states`, `oidc_exchange_codes`), à purger (#127).
- Le mobile doit appeler `/authorize`, puis ouvrir l'URL renvoyée dans un Custom Tab.
- **GitHub ne fait pas d'OIDC** : le bouton « Se connecter avec GitHub » du web n'a pas de route dans le contrat. Le groupe doit décider de le retirer ou de le traiter autrement.

## Preuves
`apps/server/test/db.test.ts` : la base refuse un login web sans liaison au navigateur, un login mobile sans
`code_challenge`, et un code d'échange réutilisé.
