// FAUSSE API DE DÉVELOPPEMENT (VITE_MOCK_API=true) - À SUPPRIMER quand le back implémente ces routes.
// Données d'exemple au format du contrat openapi.yaml, uniquement chargées par `npm run dev`.
// Elles utilisent les services du vrai catalogue (/about.json) : Météo et Discord.
import type { components } from '../shared/api/schema'

type Workflow = components['schemas']['Workflow']
type Connection = components['schemas']['Connection']
type Run = components['schemas']['Run']

const announcements = '1180000000000000001'
const general = '1180000000000000002'

export const workflows: Workflow[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    name: 'Pluie demain : prévenir le serveur',
    enabled: true,
    created_at: '2026-11-28T10:00:00Z',
    trigger: { service: 'weather', type: 'rain_tomorrow', config: { city: 'Paris', lang: 'fr' } },
    steps: [],
    condition: {
      key: 'node_1',
      ref: 'trigger.probability',
      operator: 'greater_than',
      value: '70',
      then: [
        { key: 'node_2', service: 'discord', type: 'send_message', config: { channel_id: announcements, content: 'Pluie demain à {{ trigger.city }} ({{ trigger.probability }} %).' } },
        { key: 'node_3', service: 'weather', type: 'get_weather', config: { city: 'Lyon', lang: 'fr' } },
        { key: 'node_4', service: 'discord', type: 'send_message', config: { channel_id: general, content: 'À Lyon en ce moment : {{ node_3.temp }} °C, {{ node_3.description }}.' } },
        { key: 'node_5', service: 'discord', type: 'send_message', config: { channel_id: general, content: 'Pensez au parapluie : {{ trigger.rain_mm }} mm prévus.' } },
      ],
      else: [
        { key: 'node_6', service: 'discord', type: 'send_message', config: { channel_id: general, content: 'Un peu de pluie possible demain à {{ trigger.city }}.' } },
      ],
    },
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    name: 'Relayer les annonces',
    enabled: true,
    created_at: '2026-11-25T08:00:00Z',
    trigger: { service: 'discord', type: 'new_message', config: { channel_id: announcements } },
    steps: [{ key: 'node_1', service: 'discord', type: 'send_message', config: { channel_id: general, content: '{{ trigger.author }} : {{ trigger.content }}' } }],
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    name: 'Alerte chaleur',
    enabled: true,
    created_at: '2026-11-22T18:00:00Z',
    trigger: { service: 'weather', type: 'temp_above', config: { city: 'Marseille', threshold: 30 } },
    steps: [{ key: 'node_1', service: 'discord', type: 'send_message', config: { channel_id: general, content: '{{ trigger.temp }} °C à {{ trigger.city }}, hydratez-vous.' } }],
  },
  {
    id: '10000000-0000-4000-8000-000000000004',
    name: 'Météo du matin',
    enabled: false,
    created_at: '2026-11-20T21:00:00Z',
    trigger: { service: 'weather', type: 'rain_tomorrow', config: { city: 'Lille' } },
    steps: [
      { key: 'node_1', service: 'weather', type: 'get_weather', config: { city: 'Lille' } },
      { key: 'node_2', service: 'discord', type: 'send_message', config: { channel_id: general, content: 'Lille : {{ node_1.temp }} °C, humidité {{ node_1.humidity }} %.' } },
    ],
  },
]

export const connections: Connection[] = [
  { service: 'discord', status: 'active', scopes: ['bot'], created_at: '2026-11-20T09:07:00Z' },
]

export const runs: Run[] = [
  { id: '20000000-0000-4000-8000-000000000001', workflow_id: workflows[0].id, status: 'success', started_at: '2026-12-07T17:48:00Z', finished_at: '2026-12-07T17:48:03Z' },
  { id: '20000000-0000-4000-8000-000000000002', workflow_id: workflows[1].id, status: 'success', started_at: '2026-12-07T16:50:00Z', finished_at: '2026-12-07T16:50:01Z' },
  { id: '20000000-0000-4000-8000-000000000003', workflow_id: workflows[2].id, status: 'failed', started_at: '2026-12-07T08:00:00Z', finished_at: '2026-12-07T08:00:02Z' },
]
