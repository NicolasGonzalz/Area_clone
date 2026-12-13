import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'
import { redirectTo } from '../../../shared/lib/redirect'

vi.mock('../../../shared/lib/redirect', () => ({ redirectTo: vi.fn() }))

const text = (value: string) => ({ fr: value, en: value })
const catalog = {
  catalog_version: 't',
  services: [
    { id: 'github', name: text('GitHub'), auth: 'oauth2', actions: [], reactions: [] },
    { id: 'discord', name: text('Discord'), auth: 'oauth2', actions: [], reactions: [] },
    { id: 'weather', name: text('Météo'), auth: 'api_key', actions: [], reactions: [] },
  ],
}

describe('ServicesPage', () => {
  beforeEach(() => {
    server.use(
      http.get('*/api/me', () => HttpResponse.json({ id: 'u1', email: 'lea@example.com', email_verified: true, created_at: '2026-12-01T00:00:00Z' })),
      http.get('*/api/about.json', () => HttpResponse.json(catalog)),
      http.get('*/api/connections', () =>
        HttpResponse.json([{ service: 'github', status: 'active', scopes: [], created_at: '2026-12-01T00:00:00Z' }]),
      ),
    )
  })

  it("affiche l'état de chaque service du catalogue", async () => {
    renderRoute('/services')
    const github = (await screen.findByRole('heading', { name: 'GitHub' })).closest('li')!
    expect(within(github).getByText('Connecté')).toBeInTheDocument()
    expect(screen.getByText('Aucune connexion nécessaire')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Services', current: 'page' })).toBeInTheDocument()
  })

  it("connecte un service via l'URL donnée par le serveur", async () => {
    server.use(http.get('*/api/connections/discord/authorize', () => HttpResponse.json({ url: 'https://discord.com/oauth2/authorize' })))
    const user = userEvent.setup()
    renderRoute('/services')
    await user.click(await screen.findByRole('button', { name: 'Connecter Discord' }))
    await waitFor(() => expect(redirectTo).toHaveBeenCalledWith('https://discord.com/oauth2/authorize'))
  })

  it('confirme la connexion au retour du service', async () => {
    const { router } = renderRoute('/services?connected=discord')
    expect(await screen.findByText('Discord est connecté.')).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.search).toBe(''))
  })

  it('explique un échec au retour du service', async () => {
    renderRoute('/services?service=discord&connection_error=access_denied')
    expect(await screen.findByText('La connexion à Discord a été annulée.')).toBeInTheDocument()
  })

  it("prévient quand le service n'est pas configuré sur le serveur", async () => {
    server.use(http.get('*/api/connections/discord/authorize', () => HttpResponse.json({ error: 'not_found', message: 'dev' }, { status: 404 })))
    const user = userEvent.setup()
    renderRoute('/services')
    await user.click(await screen.findByRole('button', { name: 'Connecter Discord' }))
    expect(await screen.findByText("Ce service n'est pas encore configuré sur le serveur.")).toBeInTheDocument()
  })

  it('déconnecte un service', async () => {
    let deleted = false
    server.use(
      http.delete('*/api/connections/github', () => {
        deleted = true
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    renderRoute('/services')
    await user.click(await screen.findByRole('button', { name: 'Déconnecter GitHub' }))
    await waitFor(() => expect(deleted).toBe(true))
  })
})
