// FAUSSE API DE DÉVELOPPEMENT (VITE_MOCK_API=true) - À SUPPRIMER quand le back implémente ces routes.
// Ne répond qu'aux routes du contrat que le serveur n'a pas encore. Les autres partent vers le vrai back :
// /health, /about.json, /auth/*, GET /me, et GET, POST, PUT, DELETE /workflows.
// Activer / désactiver est simulé en mémoire sur les vraies AREA, en attendant /workflows/{id}/enable et /disable.
// Retirer chaque handler dès que la route correspondante existe côté serveur.
import { bypass, http, HttpResponse } from 'msw'
import type { components } from '../shared/api/schema'
import { connections } from './data'

type WorkflowSummary = components['schemas']['WorkflowSummary']

const api = (path: string) => `*/api${path}`
const enabledIds = new Set<string>()

const error = (status: number, code: string) => HttpResponse.json({ error: code, message: `mock: ${code}` }, { status })

export const handlers = [
  // DELETE /me n'est pas encore dans le contrat : on ferme au moins la vraie session.
  http.delete(api('/me'), async ({ request }) => {
    await fetch(bypass(new URL('/api/auth/logout', request.url), { method: 'POST' }))
    return new HttpResponse(null, { status: 204 })
  }),

  http.get(api('/connections'), () => HttpResponse.json(connections)),
  http.get(api('/connections/:service/authorize'), ({ params }) => {
    const existing = connections.find((item) => item.service === params.service)
    if (existing) existing.status = 'active'
    else connections.push({ service: String(params.service), status: 'active', scopes: [], created_at: new Date().toISOString() })
    return HttpResponse.json({ url: `${window.location.origin}/services` })
  }),
  http.delete(api('/connections/:service'), ({ params }) => {
    const connection = connections.find((item) => item.service === params.service)
    if (!connection) return error(404, 'not_found')
    connection.status = 'revoked'
    return new HttpResponse(null, { status: 204 })
  }),

  http.get(api('/workflows'), async ({ request }) => {
    const response = await fetch(bypass(request))
    if (!response.ok) return response
    const list = (await response.json()) as WorkflowSummary[]
    return HttpResponse.json(list.map((workflow) => ({ ...workflow, enabled: enabledIds.has(workflow.id) })))
  }),
  http.post(api('/workflows/:id/:toggle'), async ({ params, request }) => {
    const response = await fetch(bypass(new URL(`/api/workflows/${params.id}`, request.url)))
    if (!response.ok) return response
    const { id, name, created_at, trigger } = (await response.json()) as WorkflowSummary
    if (params.toggle === 'enable') enabledIds.add(id)
    else enabledIds.delete(id)
    return HttpResponse.json({ id, name, created_at, enabled: enabledIds.has(id), trigger: { service: trigger.service, type: trigger.type } })
  }),
]
