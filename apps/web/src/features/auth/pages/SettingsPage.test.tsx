import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'
import { setTheme } from '../../../shared/theme/theme'

const me = { id: 'u1', email: 'lea@example.com', email_verified: true, created_at: '2026-12-01T00:00:00Z' }

describe('SettingsPage', () => {
  beforeEach(() => {
    setTheme('light')
    server.use(http.get('*/api/me', () => HttpResponse.json(me)))
  })

  it('change le thème et le garde', async () => {
    const user = userEvent.setup()
    renderRoute('/settings')
    await user.click(await screen.findByRole('tab', { name: 'Apparence' }))
    await user.click(screen.getByRole('radio', { name: 'Sombre' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('area.theme')).toBe('dark')
  })

  it('range la langue dans l’onglet Apparence, gardé dans l’adresse', async () => {
    const { router } = renderRoute('/settings?tab=appearance')
    expect(await screen.findByRole('tab', { name: 'Apparence', selected: true })).toBeInTheDocument()
    expect(router.state.location.search).toBe('?tab=appearance')
    expect(screen.getByRole('radiogroup', { name: 'Langue' })).toBeInTheDocument()
    expect(screen.getAllByRole('radiogroup', { name: 'Langue' })).toHaveLength(1)
  })

  it('supprime le compte après confirmation', async () => {
    let deleted = false
    server.use(
      http.delete('*/api/me', () => {
        deleted = true
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    const { router } = renderRoute('/settings?tab=privacy')
    await user.click(await screen.findByRole('button', { name: 'Supprimer mon compte' }))
    expect(await screen.findByRole('alertdialog', { name: 'Supprimer ton compte ?' })).toBeInTheDocument()
    expect(deleted).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Supprimer définitivement' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(deleted).toBe(true)
  })

  it("ramène à Mes AREA en cliquant sur le logo", async () => {
    server.use(
      http.get('*/api/workflows', () => HttpResponse.json([])),
      http.get('*/api/about.json', () => HttpResponse.json({ catalog_version: 't', services: [] })),
      http.get('*/api/connections', () => HttpResponse.json([])),
    )
    const user = userEvent.setup()
    const { router } = renderRoute('/settings')
    await user.click(await screen.findByRole('link', { name: 'AREA, retour à Mes AREA' }))
    expect(router.state.location.pathname).toBe('/workflows')
  })
})
