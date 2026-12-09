# Textes légaux

Source unique des pages légales, pour le web **et** le mobile :

| Fichier | Langue |
|---|---|
| `fr.json` | Français |
| `en.json` | Anglais |

Chaque fichier contient `updated` (date affichée en haut des pages) et trois documents : `legalNotice`
(mentions légales), `privacy` (confidentialité) et `terms` (conditions d'utilisation). Un document a un
`pageTitle`, un `title` et une liste de `sections` (`title`, `body`).

- **Web** : chargés dans i18next sous la clé `legal` ([../i18n/index.ts](../i18n/index.ts)).
- **Mobile** : Flutter ne peut pas lire un fichier hors de son dossier, donc ils sont copiés dans
  `apps/mobile/assets/legal/`. Un test du mobile échoue si la copie diffère d'ici : après une modification,
  recopier les deux fichiers.

Après une modification, mettre à jour `updated` dans les deux langues et lancer `npm run i18n:check`, qui vérifie
que les deux fichiers ont les mêmes clés.
