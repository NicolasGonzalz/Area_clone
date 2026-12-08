# ADR-0008 : Contrat 0.1.0 : un jeton Bearer pour tous les clients

- **Date** : 02/12/2026
- **Statut** : Remplacée par [ADR-0009](0009-cookie-web-bearer-mobile.md) le 07/12/2026
- **Décidé par** : Marin

## Pourquoi un ADR
C'était la règle d'authentification de la première version du contrat (`openapi.yaml` 0.1.0), utilisée par le web.

## Contexte et décision d'alors
Un seul mécanisme : `POST /auth/login` renvoie un jeton, et chaque client l'envoie en `Authorization: Bearer`.
Simple, identique pour le web et le mobile.

## Pourquoi elle a été remplacée
À la relecture du contrat par le groupe :
- côté web, le jeton devait être gardé par le JavaScript de la page (`localStorage` ou mémoire). **Une seule faille XSS** suffit alors à le voler ;
- un cookie `HttpOnly` met le jeton hors de portée du JavaScript, mais le mobile ne peut pas lire les cookies du navigateur.
Il fallait donc deux mécanismes, un par client.
