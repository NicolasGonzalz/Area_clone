import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'

const me = { id: 'u1', email: 'lea@example.com', email_verified: true, created_at: '2026-12-01T00:00:00Z' }

describe('AuthCallbackPage', () => {
  it('va vers les AREA quand le serveur a posé la session', async () => {
    server.use(
      http.get('*/api/me', () => HttpResponse.json(me)),
      http.get('*/api/workflows', () => HttpResponse.json([])),
      http.get('*/api/about.json', () => HttpResponse.json({ catalog_version: 't', services: [] })),
      http.get('*/api/connections', () => HttpResponse.json([])),
    )
    const { router } = renderRoute('/auth/callback')
    await waitFor(() => expect(router.state.location.pathname).toBe('/workflows'))
  })

  it("propose de créer un compte quand les conditions n'ont pas été acceptées", async () => {
    renderRoute('/auth/callback?error=terms_not_accepted')
    expect(await screen.findByRole('status')).toHaveTextContent("Aucun compte n'existe encore")
    expect(screen.getByRole('link', { name: 'Créer un compte' })).toHaveAttribute('href', '/register')
  })

  it('explique que Google ne répond pas', async () => {
    renderRoute('/auth/callback?error=provider_unreachable')
    expect(await screen.findByRole('status')).toHaveTextContent('Google ne répond pas')
  })

  it('explique un compte local déjà existant', async () => {
    renderRoute('/auth/callback?error=email_taken')
    expect(await screen.findByRole('status')).toHaveTextContent('Un compte existe déjà')
  })
})
