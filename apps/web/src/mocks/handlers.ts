// FAUSSE API DE DÉVELOPPEMENT (VITE_MOCK_API=true) - À SUPPRIMER quand le back implémente ces routes.
// Ne répond qu'aux routes du contrat que le serveur n'a pas encore. Les autres partent vers le vrai back :
// /health, /about.json, /auth/register, /auth/verify-email, /auth/login, /auth/logout et GET /me.
// Retirer chaque handler dès que la route correspondante existe côté serveur.
import { bypass, http, HttpResponse } from 'msw'
import type { components } from '../shared/api/schema'
import { connections, runs, workflows } from './data'

type WorkflowInput = components['schemas']['WorkflowInput']

const api = (path: string) => `*/api${path}`

const error = (status: number, code: string) => HttpResponse.json({ error: code, message: `mock: ${code}` }, { status })

function summary(workflow: (typeof workflows)[number]) {
  const { id, name, enabled, created_at, trigger } = workflow
  return { id, name, enabled, created_at, trigger: { service: trigger.service, type: trigger.type } }
}

function findWorkflow(id: unknown) {
  return workflows.find((workflow) => workflow.id === id)
}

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

  http.get(api('/workflows'), () => HttpResponse.json(workflows.map(summary))),
  http.post(api('/workflows'), async ({ request }) => {
    const input = (await request.json()) as WorkflowInput
    const workflow = { ...input, id: crypto.randomUUID(), enabled: false, created_at: new Date().toISOString() }
    workflows.push(workflow)
    return HttpResponse.json(workflow, { status: 201 })
  }),
  http.get(api('/workflows/:id'), ({ params }) => {
    const workflow = findWorkflow(params.id)
    return workflow ? HttpResponse.json(workflow) : error(404, 'not_found')
  }),
  http.put(api('/workflows/:id'), async ({ params, request }) => {
    const workflow = findWorkflow(params.id)
    if (!workflow) return error(404, 'not_found')
    Object.assign(workflow, (await request.json()) as WorkflowInput)
    return HttpResponse.json(workflow)
  }),
  http.delete(api('/workflows/:id'), ({ params }) => {
    const index = workflows.findIndex((workflow) => workflow.id === params.id)
    if (index === -1) return error(404, 'not_found')
    workflows.splice(index, 1)
    return new HttpResponse(null, { status: 204 })
  }),
  http.post(api('/workflows/:id/:toggle'), ({ params }) => {
    const workflow = findWorkflow(params.id)
    if (!workflow) return error(404, 'not_found')
    workflow.enabled = params.toggle === 'enable'
    return HttpResponse.json(summary(workflow))
  }),
  http.get(api('/workflows/:id/runs'), ({ params }) =>
    HttpResponse.json(runs.filter((run) => run.workflow_id === params.id)),
  ),
]
