// FAUSSE API DE DÉVELOPPEMENT (VITE_MOCK_API=true) - À SUPPRIMER quand le back implémente ces routes.
// Services connectés d'exemple, au format du contrat openapi.yaml, uniquement chargés par `npm run dev`.
import type { components } from '../shared/api/schema'

type Connection = components['schemas']['Connection']

export const connections: Connection[] = [
  { service: 'discord', status: 'active', scopes: ['bot'], created_at: '2026-11-20T09:07:00Z' },
]
