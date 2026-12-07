// FAUSSE API DE DÉVELOPPEMENT (VITE_MOCK_API=true) - À SUPPRIMER quand le back implémente ces routes.
// Imite les réponses du contrat openapi.yaml, en mémoire. La « session » est gardée dans sessionStorage
// pour survivre à un rechargement, comme le ferait le cookie du vrai serveur.
import { http, HttpResponse } from 'msw'
import type { components } from '../shared/api/schema'
import { catalog, connections, runs, user, workflows } from './data'

type WorkflowInput = components['schemas']['WorkflowInput']

const api = (path: string) => `*/api${path}`
const sessionKey = 'area.mock.session'

function isLoggedIn() {
  return sessionStorage.getItem(sessionKey) === '1'
}

function setLoggedIn(value: boolean) {
  if (value) sessionStorage.setItem(sessionKey, '1')
  else sessionStorage.removeItem(sessionKey)
}

const error = (status: number, code: string) => HttpResponse.json({ error: code, message: `mock: ${code}` }, { status })
const unauthorized = () => error(401, 'unauthorized')

function summary(workflow: (typeof workflows)[number]) {
  const { id, name, enabled, created_at, trigger } = workflow
  return { id, name, enabled, created_at, trigger: { service: trigger.service, type: trigger.type } }
}

function findWorkflow(id: unknown) {
  return workflows.find((workflow) => workflow.id === id)
}

export const handlers = [
  http.get(api('/health'), () => HttpResponse.json({ status: 'ok', version: 'mock' })),
  http.get(api('/about.json'), () => HttpResponse.json(catalog)),

  http.post(api('/auth/login'), () => {
    setLoggedIn(true)
    return new HttpResponse(null, { status: 204 })
  }),
  http.post(api('/auth/logout'), () => {
    setLoggedIn(false)
    return new HttpResponse(null, { status: 204 })
  }),
  http.post(api('/auth/register'), async ({ request }) => {
    const body = (await request.json()) as { email: string }
    return HttpResponse.json({ ...user, email: body.email, email_verified: false }, { status: 201 })
  }),
  http.post(api('/auth/verify-email'), () => new HttpResponse(null, { status: 204 })),
  http.get(api('/auth/oidc/:provider/authorize'), () => {
    setLoggedIn(true)
    return HttpResponse.json({ url: `${window.location.origin}/auth/callback` })
  }),
  http.get(api('/me'), () => (isLoggedIn() ? HttpResponse.json(user) : unauthorized())),
  http.delete(api('/me'), () => {
    setLoggedIn(false)
    return new HttpResponse(null, { status: 204 })
  }),

  http.get(api('/connections'), () => (isLoggedIn() ? HttpResponse.json(connections) : unauthorized())),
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

  http.get(api('/workflows'), () => (isLoggedIn() ? HttpResponse.json(workflows.map(summary)) : unauthorized())),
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
