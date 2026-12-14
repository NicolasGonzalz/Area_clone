import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'

const workflowsUrl = '*/api/workflows'
const workflow = {
  id: '11111111-1111-1111-1111-111111111111',
  name: 'Mail vers Discord',
  enabled: true,
  created_at: '2026-12-04T00:00:00Z',
  trigger: { service: 'gmail', type: 'new_mail' },
}
const me = { id: 'u1', email: 'lea@example.com', email_verified: true, created_at: '2026-12-01T00:00:00Z' }
const unauthorized = () => HttpResponse.json({ error: 'unauthorized', message: 'dev' }, { status: 401 })

let loggedIn = true

describe('WorkflowsPage', () => {
  beforeEach(() => {
    loggedIn = true
    server.use(
      http.get('*/api/me', () => (loggedIn ? HttpResponse.json(me) : unauthorized())),
      http.get('*/api/about.json', () => HttpResponse.json({ catalog_version: 'test', services: [] })),
      http.get('*/api/connections', () => HttpResponse.json([])),
    )
  })

  it('liste les workflows avec leur état', async () => {
    server.use(http.get(workflowsUrl, () => HttpResponse.json([workflow])))
    renderRoute('/workflows')

    expect(await screen.findByText('Mail vers Discord')).toBeInTheDocument()
    expect(document.title).toBe('Mes AREA - AREA')
  })

  it('calcule les statistiques et la dernière exécution depuis les vrais runs', async () => {
    const now = Date.now()
    const run = (id: string, status: string, daysAgo: number) => ({
      id,
      workflow_id: workflow.id,
      status,
      started_at: new Date(now - daysAgo * 86_400_000).toISOString(),
      finished_at: new Date(now - daysAgo * 86_400_000 + 2000).toISOString(),
    })
    server.use(
      http.get(workflowsUrl, () => HttpResponse.json([workflow])),
      http.get('*/api/workflows/:id/runs', () =>
        HttpResponse.json([run('r1', 'failed', 1), run('r2', 'success', 2), run('r3', 'success', 3), run('r4', 'success', 10)]),
      ),
    )
    renderRoute('/workflows')

    expect(await screen.findByText('Échouée')).toBeInTheDocument()
    expect(screen.getByText('Exécutions (7 j)').nextElementSibling).toHaveTextContent('3')
    expect(screen.getByText('Taux de réussite').nextElementSibling).toHaveTextContent('67')
    expect(screen.getByRole('link', { name: 'Historique de « Mail vers Discord »' })).toHaveAttribute(
      'href',
      `/workflows/${workflow.id}/runs`,
    )
  })

  it('propose un lien pour aller directement au contenu', async () => {
    server.use(http.get(workflowsUrl, () => HttpResponse.json([])))
    renderRoute('/workflows')

    const skip = await screen.findByRole('link', { name: 'Aller au contenu' })
    expect(skip).toHaveAttribute('href', '#main-content')
    expect(document.getElementById('main-content')?.tagName).toBe('MAIN')
  })

  it("active une AREA avec l'interrupteur", async () => {
    let enabledId = ''
    server.use(
      http.get(workflowsUrl, () => HttpResponse.json([{ ...workflow, enabled: false }])),
      http.post('*/api/workflows/:id/enable', ({ params }) => {
        enabledId = String(params.id)
        return HttpResponse.json({ ...workflow, enabled: true })
      }),
    )
    const user = userEvent.setup()
    renderRoute('/workflows')
    const toggle = await screen.findByRole('switch', { name: 'Activer « Mail vers Discord »' })
    expect(toggle).not.toBeChecked()
    await user.click(toggle)

    await waitFor(() => expect(toggle).toBeChecked())
    expect(enabledId).toBe(workflow.id)
  })

  it("explique pourquoi le serveur refuse d'activer une AREA", async () => {
    server.use(
      http.get(workflowsUrl, () => HttpResponse.json([{ ...workflow, enabled: false }])),
      http.post('*/api/workflows/:id/enable', () =>
        HttpResponse.json(
          { error: 'service_not_connected', message: 'dev', details: [{ path: 'steps[0].service', message: 'dev' }] },
          { status: 422 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderRoute('/workflows')
    const toggle = await screen.findByRole('switch', { name: 'Activer « Mail vers Discord »' })
    await user.click(toggle)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Impossible de changer l'état de « Mail vers Discord » : Connecte d'abord les services utilisés par cette AREA, dans Services.",
    )
    expect(toggle).not.toBeChecked()
  })

  it("signale un service dont l'accès est révoqué", async () => {
    server.use(
      http.get(workflowsUrl, () => HttpResponse.json([])),
      http.get('*/api/connections', () =>
        HttpResponse.json([{ service: 'google_drive', status: 'revoked', scopes: [], created_at: '2026-12-01T00:00:00Z' }]),
      ),
    )
    renderRoute('/workflows')
    expect(await screen.findByText('google_drive : accès révoqué')).toBeInTheDocument()
  })

  it("signale un déclencheur en échec avec sa raison", async () => {
    server.use(
      http.get(workflowsUrl, () =>
        HttpResponse.json([
          { ...workflow, trigger_error: { code: 'weather_not_configured', at: '2026-12-14T10:00:00Z' } },
          { ...workflow, id: '22222222-2222-2222-2222-222222222222', name: 'Autre', trigger_error: { code: 'new_code', at: '2026-12-14T10:00:00Z' } },
        ]),
      ),
    )
    renderRoute('/workflows')

    expect(await screen.findByText(/Le déclencheur ne marche pas : la clé OpenWeather n'est pas configurée sur le serveur/)).toBeInTheDocument()
    expect(screen.getByText(/Le déclencheur ne marche pas : erreur inconnue \(new_code\)/)).toBeInTheDocument()
    expect(screen.getByText('À corriger').parentElement).toHaveTextContent('« Mail vers Discord » : déclencheur en échec')
  })

  it('propose de réessayer quand le serveur est injoignable', async () => {
    server.use(http.get(workflowsUrl, () => HttpResponse.error()))
    renderRoute('/workflows')

    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('Impossible de joindre le serveur.')
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })

  it('renvoie vers la connexion quand la session a expiré côté serveur', async () => {
    server.use(
      http.get(workflowsUrl, () => {
        loggedIn = false
        return unauthorized()
      }),
    )
    const { router } = renderRoute('/workflows')

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('se déconnecte', async () => {
    let loggedOut = false
    let contentType: string | null = ''
    server.use(
      http.get(workflowsUrl, () => HttpResponse.json([])),
      http.post('*/api/auth/logout', ({ request }) => {
        contentType = request.headers.get('content-type')
        loggedOut = true
        loggedIn = false
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    const { router } = renderRoute('/workflows')
    await user.click(await screen.findByRole('button', { name: 'Se déconnecter' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(loggedOut).toBe(true)
    expect(contentType).toBeNull()
  })
})
