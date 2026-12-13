# Sélection des features additionnelles

Groupe de 4 : il faut une difficulté totale **D ≥ 8**. Nous visons **11** pour garder une marge, car une feature
dont un critère n'est pas démontrable ne rapporte rien.

Les critères d'acceptation de chaque feature sont ceux de `sujet/area-additional_features.pdf`.

## Sélection

| Feature | Diff. | Responsable |
|---|---|---|
| ENG-RETRY : retries et idempotence | 2 | Daniel |
| SEC-CRYPTO : chiffrement au repos | 2 | Marin |
| SEC-AUTH : durcissement de l'authentification | 2 | Nicolas |
| ENG-TEMPLATES : templates partageables | 3 | Evans |
| SEC-DEPS : scan des dépendances | 1 | Nicolas |
| ENG-ADR : décisions d'architecture | 1 | Tous |
| **Total** | **11** | |

Chaque membre porte au moins 2 points.

## Pourquoi ces choix

- **ENG-RETRY** : l'exécution des workflows dépend de services tiers qui échouent. Apprendre à rejouer sans
  répéter un effet de bord (idempotence, dead letter) est au cœur du moteur. Elle s'appuie sur la file Postgres
  déjà prévue, sans broker.
- **SEC-CRYPTO** : la base contient les tokens OAuth des utilisateurs, la donnée la plus sensible du produit.
  Personne dans l'équipe n'a encore mis en place un chiffrement authentifié avec rotation de clé.
- **SEC-AUTH** : OIDC et OAuth2 sont nouveaux pour nous. Cette feature oblige à comprendre PKCE, les redirections
  et la limitation de débit, et à le prouver aussi sur le mobile (PKCE app ↔ serveur, ADR-0010 et 0013).
- **ENG-TEMPLATES** : un format d'export versionné, sans secrets, vérifié à l'import. Ça fait travailler le web
  sur autre chose que de l'affichage : validation, gestion d'erreurs, compatibilité de versions.
- **SEC-DEPS** : s'ajoute à la CI existante. Le PoC back-end a déjà montré, avec Trivy, que les failles viennent
  surtout des images de base.
- **ENG-ADR** : le sujet demande déjà de documenter les décisions d'architecture. Les ADR rendent ce travail
  vérifiable et préparent la défense individuelle.

Domaines couverts : ingénierie logicielle (ENG) et sécurité (SEC).

## Révision

La sélection peut être modifiée une fois, au MVP. Options de repli :

- si ENG-TEMPLATES est trop lourde pour le responsable web : la remplacer par SYS-HEALTH + SYS-SECRETS (1 + 1) ;
- pour couvrir le domaine systèmes (SYS) : ajouter SYS-HEALTH (1).
