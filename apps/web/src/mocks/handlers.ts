// FAUSSE API DE DÉVELOPPEMENT (VITE_MOCK_API=true) - À SUPPRIMER quand le back implémente ces routes.
// Ne répond qu'aux routes du contrat que le serveur n'a pas encore. Les autres partent vers le vrai back :
// /health, /about.json, /auth/*, GET /me et /workflows (dont activer et désactiver).
// Retirer chaque handler dès que la route correspondante existe côté serveur.
import { bypass, http, HttpResponse } from 'msw'
import { connections } from './data'

const api = (path: string) => `*/api${path}`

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
]
