import { beforeEach, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'

const workflowId = '11111111-1111-1111-1111-111111111111'
const workflow = {
  id: workflowId,
  name: 'Alerte chaleur',
  enabled: true,
  created_at: '2026-12-04T00:00:00Z',
  trigger: { service: 'weather', type: 'temp_above' },
}
const run = {
  id: '22222222-2222-2222-2222-222222222222',
  workflow_id: workflowId,
  status: 'failed',
  started_at: '2026-12-12T10:00:00Z',
  finished_at: '2026-12-12T10:00:03Z',
}

describe('RunsPage', () => {
  beforeEach(() => {
    server.use(
      http.get('*/api/me', () => HttpResponse.json({ id: 'u1', email: 'lea@example.com', email_verified: true, created_at: '2026-12-01T00:00:00Z' })),
      http.get('*/api/workflows', () => HttpResponse.json([workflow])),
      http.get('*/api/about.json', () => HttpResponse.json({ catalog_version: 't', services: [] })),
    )
  })

  it("liste les exécutions et montre les étapes d'une exécution", async () => {
    server.use(
      http.get('*/api/workflows/:id/runs', () => HttpResponse.json([run])),
      http.get('*/api/runs/:id', () =>
        HttpResponse.json({
          ...run,
          steps: [
            { node_key: 'trigger', service: 'weather', type: 'temp_above', status: 'success', input: null, output: { temp: 31 }, error: null },
            { node_key: 'node_1', service: 'discord', type: 'send_message', status: 'failed', input: { content: 'Il fait 31 °C' }, output: null, error: 'discord_forbidden' },
          ],
        }),
      ),
    )
    const user = userEvent.setup()
    renderRoute(`/workflows/${workflowId}/runs`)

    expect(await screen.findByRole('heading', { name: 'Historique de « Alerte chaleur »' })).toBeInTheDocument()
    expect(document.title).toBe('Historique de Alerte chaleur - AREA')
    expect(screen.getByText('Échouée')).toBeInTheDocument()

    const toggle = screen.getByRole('button', { name: /Voir les étapes/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)

    expect(await screen.findByText('Erreur : discord_forbidden')).toBeInTheDocument()
    expect(screen.getByText(/Il fait 31 °C/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Masquer les étapes/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it("dit quand l'AREA n'a jamais été exécutée", async () => {
    server.use(http.get('*/api/workflows/:id/runs', () => HttpResponse.json([])))
    renderRoute(`/workflows/${workflowId}/runs`)
    expect(await screen.findByText("Cette AREA n'a encore jamais été exécutée.")).toBeInTheDocument()
  })
})
