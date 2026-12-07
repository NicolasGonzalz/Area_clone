// FAUSSE API DE DÉVELOPPEMENT (VITE_MOCK_API=true) - À SUPPRIMER quand le back implémente ces routes.
// Données d'exemple au format du contrat openapi.yaml, uniquement chargées par `npm run dev`.
import type { components } from '../shared/api/schema'

type Catalog = components['schemas']['Catalog']
type Workflow = components['schemas']['Workflow']
type Connection = components['schemas']['Connection']
type Run = components['schemas']['Run']
type User = components['schemas']['User']

const text = (fr: string, en: string) => ({ fr, en })
const stringParam = (description: string) => ({ type: 'string', description })

export const user: User = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'lea.martin@example.com',
  email_verified: true,
  created_at: '2026-11-20T09:00:00Z',
}

export const catalog: Catalog = {
  catalog_version: 'mock-1',
  services: [
    {
      id: 'github',
      name: text('GitHub', 'GitHub'),
      auth: 'oauth2',
      actions: [
        {
          type: 'issue_opened',
          name: text('Issue ouverte', 'Issue opened'),
          description: text('Une issue est ouverte sur un dépôt.', 'An issue is opened on a repository.'),
          params: { type: 'object', required: ['repository'], properties: { repository: stringParam('owner/repo') } },
          outputs: [
            { key: 'title', type: 'string', description: text("Titre de l'issue", 'Issue title') },
            { key: 'url', type: 'string', description: text("Lien de l'issue", 'Issue link') },
            { key: 'author', type: 'string', description: text('Auteur', 'Author') },
            { key: 'labels', type: 'string', description: text('Étiquettes', 'Labels') },
            { key: 'number', type: 'number', description: text('Numéro', 'Number') },
          ],
        },
      ],
      reactions: [
        {
          type: 'comment_issue',
          name: text('Commenter une issue', 'Comment on an issue'),
          description: text('Ajoute un commentaire à une issue.', 'Adds a comment to an issue.'),
          params: {
            type: 'object',
            required: ['repository', 'issue_number', 'body'],
            properties: {
              repository: stringParam('owner/repo'),
              issue_number: { type: 'number' },
              body: stringParam('Texte du commentaire'),
            },
          },
          outputs: [{ key: 'comment_url', type: 'string', description: text('Lien du commentaire', 'Comment link') }],
        },
      ],
    },
    {
      id: 'gmail',
      name: text('Gmail', 'Gmail'),
      auth: 'oauth2',
      actions: [
        {
          type: 'new_mail',
          name: text('Nouveau mail', 'New email'),
          description: text('Un mail arrive dans la boîte de réception.', 'An email arrives in the inbox.'),
          params: { type: 'object', properties: { from: stringParam('Expéditeur (facultatif)') } },
          outputs: [
            { key: 'subject', type: 'string', description: text('Sujet', 'Subject') },
            { key: 'from', type: 'string', description: text('Expéditeur', 'Sender') },
            { key: 'snippet', type: 'string', description: text('Début du mail', 'Email preview') },
          ],
        },
      ],
      reactions: [
        {
          type: 'send_mail',
          name: text('Envoyer un mail', 'Send an email'),
          description: text('Envoie un mail depuis le compte connecté.', 'Sends an email from the connected account.'),
          params: {
            type: 'object',
            required: ['to', 'subject', 'body'],
            properties: { to: stringParam('Destinataire'), subject: stringParam('Sujet'), body: stringParam('Message') },
          },
          outputs: [{ key: 'message_id', type: 'string', description: text('Identifiant du mail', 'Email id') }],
        },
      ],
    },
    {
      id: 'discord',
      name: text('Discord', 'Discord'),
      auth: 'oauth2',
      actions: [],
      reactions: [
        {
          type: 'send_message',
          name: text('Envoyer un message', 'Send a message'),
          description: text('Publie un message dans un salon.', 'Posts a message in a channel.'),
          params: {
            type: 'object',
            required: ['channel', 'message'],
            properties: { channel: stringParam('Salon'), message: stringParam('Message') },
          },
          outputs: [{ key: 'message_url', type: 'string', description: text('Lien du message', 'Message link') }],
        },
      ],
    },
    {
      id: 'google_drive',
      name: text('Google Drive', 'Google Drive'),
      auth: 'oauth2',
      actions: [],
      reactions: [
        {
          type: 'create_document',
          name: text('Créer un document', 'Create a document'),
          description: text('Crée un document Google Docs.', 'Creates a Google Docs document.'),
          params: {
            type: 'object',
            required: ['title', 'content'],
            properties: { title: stringParam('Titre'), content: stringParam('Contenu') },
          },
          outputs: [{ key: 'file_id', type: 'string', description: text('Identifiant du fichier', 'File id') }],
        },
      ],
    },
    {
      id: 'spotify',
      name: text('Spotify', 'Spotify'),
      auth: 'oauth2',
      actions: [
        {
          type: 'track_liked',
          name: text('Titre liké', 'Liked track'),
          description: text('Un titre est ajouté aux favoris.', 'A track is added to liked songs.'),
          params: { type: 'object', properties: {} },
          outputs: [
            { key: 'track', type: 'string', description: text('Titre', 'Track') },
            { key: 'artist', type: 'string', description: text('Artiste', 'Artist') },
          ],
        },
      ],
      reactions: [
        {
          type: 'add_to_playlist',
          name: text('Ajouter à une playlist', 'Add to a playlist'),
          description: text('Ajoute un titre à une playlist.', 'Adds a track to a playlist.'),
          params: {
            type: 'object',
            required: ['playlist', 'track'],
            properties: { playlist: stringParam('Playlist'), track: stringParam('Titre') },
          },
          outputs: [],
        },
      ],
    },
    {
      id: 'weather',
      name: text('Météo', 'Weather'),
      auth: 'api_key',
      actions: [
        {
          type: 'rain_forecast',
          name: text('Prévision de pluie', 'Rain forecast'),
          description: text('Il est prévu qu’il pleuve demain.', 'Rain is forecast for tomorrow.'),
          params: { type: 'object', required: ['city'], properties: { city: stringParam('Ville') } },
          outputs: [
            { key: 'city', type: 'string', description: text('Ville', 'City') },
            { key: 'probability', type: 'number', description: text('Probabilité (%)', 'Probability (%)') },
          ],
        },
      ],
      reactions: [],
    },
  ],
}

export const workflows: Workflow[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    name: 'Bug urgent : alerter l’équipe',
    enabled: true,
    created_at: '2026-11-28T10:00:00Z',
    trigger: { service: 'github', type: 'issue_opened', config: { repository: 'epitech/area' } },
    steps: [],
    condition: {
      key: 'node_1',
      ref: 'trigger.labels',
      operator: 'contains',
      value: 'urgent',
      then: [
        { key: 'node_2', service: 'discord', type: 'send_message', config: { channel: '#alertes-prod', message: 'Bug urgent : {{ trigger.title }} {{ trigger.url }}' } },
        { key: 'node_3', service: 'gmail', type: 'send_mail', config: { to: 'responsable@example.com', subject: 'Bug urgent #{{ trigger.number }}', body: '{{ trigger.title }}' } },
        { key: 'node_4', service: 'google_drive', type: 'create_document', config: { title: 'Post-mortem {{ trigger.title }}', content: '{{ trigger.url }}' } },
        { key: 'node_5', service: 'github', type: 'comment_issue', config: { repository: 'epitech/area', issue_number: '{{ trigger.number }}', body: "Pris en charge, l'équipe est prévenue." } },
      ],
      else: [
        { key: 'node_6', service: 'discord', type: 'send_message', config: { channel: '#backlog', message: '{{ trigger.title }}' } },
      ],
    },
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    name: 'Mails du prof sur Discord',
    enabled: true,
    created_at: '2026-11-25T08:00:00Z',
    trigger: { service: 'gmail', type: 'new_mail', config: { from: 'prof@epitech.eu' } },
    steps: [{ key: 'node_1', service: 'discord', type: 'send_message', config: { channel: '#cours', message: '{{ trigger.subject }}' } }],
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    name: 'Rappel parapluie',
    enabled: true,
    created_at: '2026-11-22T18:00:00Z',
    trigger: { service: 'weather', type: 'rain_forecast', config: { city: 'Paris' } },
    steps: [{ key: 'node_1', service: 'gmail', type: 'send_mail', config: { to: 'lea.martin@example.com', subject: 'Prends un parapluie', body: 'Pluie à {{ trigger.probability }} % demain à {{ trigger.city }}.' } }],
  },
  {
    id: '10000000-0000-4000-8000-000000000004',
    name: 'Titres likés dans une playlist',
    enabled: false,
    created_at: '2026-11-20T21:00:00Z',
    trigger: { service: 'spotify', type: 'track_liked', config: {} },
    steps: [{ key: 'node_1', service: 'spotify', type: 'add_to_playlist', config: { playlist: 'Découvertes', track: '{{ trigger.track }}' } }],
  },
]

export const connections: Connection[] = [
  { service: 'github', status: 'active', scopes: ['repo'], created_at: '2026-11-20T09:05:00Z' },
  { service: 'gmail', status: 'active', scopes: ['gmail.send', 'gmail.readonly'], created_at: '2026-11-20T09:06:00Z' },
  { service: 'discord', status: 'active', scopes: ['bot'], created_at: '2026-11-20T09:07:00Z' },
  { service: 'spotify', status: 'active', scopes: ['user-library-read'], created_at: '2026-11-20T09:08:00Z' },
  { service: 'google_drive', status: 'revoked', scopes: ['drive.file'], created_at: '2026-11-20T09:09:00Z' },
]

export const runs: Run[] = [
  { id: '20000000-0000-4000-8000-000000000001', workflow_id: workflows[0].id, status: 'success', started_at: '2026-12-07T17:48:00Z', finished_at: '2026-12-07T17:48:03Z' },
  { id: '20000000-0000-4000-8000-000000000002', workflow_id: workflows[1].id, status: 'success', started_at: '2026-12-07T16:50:00Z', finished_at: '2026-12-07T16:50:01Z' },
  { id: '20000000-0000-4000-8000-000000000003', workflow_id: workflows[2].id, status: 'failed', started_at: '2026-12-07T08:00:00Z', finished_at: '2026-12-07T08:00:02Z' },
]
