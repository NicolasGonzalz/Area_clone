# Modèles d'AREA (ENG-TEMPLATES)

« Je veux partager une automatisation sans partager mes identifiants. » Un utilisateur exporte une AREA dans un
fichier, un autre l'importe et l'AREA utilise ses propres services connectés.

## Utilisation

- **Exporter** : Mes AREA, bouton « Exporter » sur la ligne de l'AREA. Le navigateur télécharge un fichier
  `nom-de-l-area.area.json`.
- **Importer** : Mes AREA, « Importer une AREA », puis « Choisir un fichier ». La page vérifie le fichier, affiche
  l'AREA et l'état de chaque service utilisé, puis « Importer » la crée et ouvre le builder pour vérifier ses
  paramètres.

## Format, version 1

```json
{
  "format": "area-template",
  "version": 1,
  "exported_at": "2026-12-14T10:00:00.000Z",
  "workflow": {
    "name": "Alerte chaleur",
    "trigger": { "service": "weather", "type": "temp_above", "config": { "city": "Paris", "threshold": 30 } },
    "steps": [{ "key": "node_1", "service": "weather", "type": "get_weather", "config": { "city": "{{ trigger.city }}" } }],
    "condition": { "key": "node_2", "ref": "trigger.temp", "operator": "greater_than", "value": "35", "then": [], "else": [] }
  },
  "sha256": "64 caractères hexadécimaux"
}
```

| Champ | Contenu |
|---|---|
| `format` | Toujours `area-template` : un autre JSON est refusé comme « pas un modèle d'AREA » |
| `version` | Version du format, entier. Actuelle : `1` |
| `exported_at` | Date de l'export, informative, hors empreinte |
| `workflow` | Le corps `WorkflowInput` du contrat `openapi.yaml` : nom, déclencheur, réactions, condition |
| `sha256` | Empreinte SHA-256 de `{ format, version, workflow }` écrit en JSON canonique (clés triées, sans espaces) |

Exemples de fichiers, valides et refusés : [apps/web/src/features/workflows/model/\_\_fixtures\_\_/](../apps/web/src/features/workflows/model/__fixtures__/).

## Ce que le fichier ne contient pas

`workflow` est construit à partir d'une liste blanche de champs (`pickWorkflow` dans
[template.ts](../apps/web/src/features/workflows/model/template.ts)), jamais en copiant l'objet renvoyé par le
serveur. Le fichier ne contient donc ni identifiant de l'AREA ou de l'utilisateur, ni date de création, ni état
actif, ni jeton : les jetons OAuth restent chiffrés côté serveur et ne sont jamais envoyés au front.

Les paramètres des étapes sont repris tels quels (ville, salon Discord, dépôt GitHub). Ce ne sont pas des
identifiants de connexion, mais ils peuvent viser les ressources de l'auteur : la page d'import le rappelle, et le
serveur vérifie à l'activation qu'un salon Discord appartient bien au serveur de la personne qui active.

## Vérifications à l'import

Dans cet ordre, et rien n'est créé tant qu'une étape échoue :

| Vérification | Refus affiché |
|---|---|
| Taille au plus 1 Mo | « Ce fichier est trop gros… » |
| JSON lisible | « Ce fichier n'est pas un JSON lisible. » |
| `format` égal à `area-template` | « Ce fichier n'est pas un modèle d'AREA. » |
| `version` plus récente que celle du front | « Ce modèle vient d'une version plus récente d'AREA… » |
| Structure : nom, déclencheur, réactions avec clé, condition à deux branches | « Ce modèle est incomplet ou mal formé. » |
| Empreinte `sha256` recalculée identique | « Ce modèle a été modifié après son export. » |
| Chaque service existe sur ce serveur, et chaque service OAuth2 est connecté par l'utilisateur | Liste des services manquants par leur nom, bouton « Importer » désactivé, lien vers Services |
| Le serveur valide l'AREA (`POST /workflows`, 422 sinon) | Message d'erreur du serveur |

L'AREA créée appartient à la personne qui importe et utilise ses propres connexions : le serveur lie chaque étape
aux services connectés de l'utilisateur au moment de l'exécution.

## Versions

- La version augmente quand le sens d'un champ change ou qu'un champ obligatoire apparaît.
- Un fichier d'une version **plus récente** que celle du front est refusé, avec un message qui demande de mettre
  AREA à jour.
- Un fichier d'une version **plus ancienne** reste importable : chaque nouvelle version ajoute une conversion depuis
  la précédente, appliquée avant la vérification de structure. La version 1 étant la première, il n'y en a pas
  encore.
- L'empreinte est calculée avec la version écrite dans le fichier : changer `version` à la main la casse.

## Limites

- **L'empreinte détecte une modification, pas une falsification.** Elle est calculée par le front, sans secret :
  quelqu'un qui modifie le fichier peut recalculer l'empreinte. Elle protège contre un fichier abîmé ou retouché à
  la main sans précaution. Une vraie signature demande une clé que seul le serveur connaît (HMAC) : à prévoir avec
  le back pour le Final, avec des routes d'export et d'import côté serveur.
- La structure est aussi revérifiée par le serveur à la création : un fichier qui passerait les contrôles du front
  sans respecter le catalogue est refusé par `POST /workflows`.
- L'import est réservé au web, comme le builder.
