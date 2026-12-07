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
    server.use(http.get('*/api/me', () => (loggedIn ? HttpResponse.json(me) : unauthorized())))
  })

  it('liste les workflows avec leur état', async () => {
    server.use(http.get(workflowsUrl, () => HttpResponse.json([workflow])))
    renderRoute('/workflows')

    expect(await screen.findByText('Mail vers Discord')).toBeInTheDocument()
    expect(screen.getByText('Activé')).toBeInTheDocument()
    expect(document.title).toBe('Mes workflows - AREA')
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
    server.use(
      http.get(workflowsUrl, () => HttpResponse.json([])),
      http.post('*/api/auth/logout', () => {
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
  })
})
