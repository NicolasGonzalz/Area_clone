import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import axe from 'axe-core'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'
import { redirectTo } from '../../../shared/lib/redirect'

vi.mock('../../../shared/lib/redirect', () => ({ redirectTo: vi.fn() }))

const registerUrl = '*/api/auth/register'

type FillOptions = { password?: string; confirm?: string; acceptTerms?: boolean }

async function fillForm({ password = 'a-long-password', confirm, acceptTerms = true }: FillOptions = {}) {
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'Adresse email' }), 'lea@example.com')
  await user.type(screen.getByLabelText('Mot de passe'), password)
  await user.type(screen.getByLabelText('Confirme le mot de passe'), confirm ?? password)
  if (acceptTerms) await user.click(screen.getByRole('checkbox', { name: /J'accepte les conditions/ }))
  await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))
}

describe('RegisterPage', () => {
  it('affiche le formulaire et le titre de la page', async () => {
    renderRoute('/register')
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Crée ton compte')
    expect(screen.getByText('Au moins 12 caractères.')).toBeInTheDocument()
    expect(document.title).toBe('Créer un compte - AREA')
  })

  it('refuse un mot de passe trop court', async () => {
    renderRoute('/register')
    await fillForm({ password: 'court' })
    expect(await screen.findAllByText('Au moins 12 caractères.')).toHaveLength(2)
  })

  it('refuse deux mots de passe différents', async () => {
    renderRoute('/register')
    await fillForm({ confirm: 'another-long-password' })
    expect(await screen.findByText('Les mots de passe ne correspondent pas.')).toBeInTheDocument()
  })

  it('exige d\'accepter les conditions', async () => {
    renderRoute('/register')
    await fillForm({ acceptTerms: false })
    expect(await screen.findByText('Tu dois accepter les conditions pour créer un compte.')).toBeInTheDocument()
  })

  it("annonce l'email de confirmation après la création", async () => {
    let body: unknown
    server.use(
      http.post(registerUrl, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ id: '1', email: 'lea@example.com', email_verified: false, created_at: '2026-12-04T00:00:00Z' }, { status: 201 })
      }),
    )
    renderRoute('/register')
    await fillForm()
    expect((await screen.findByText(/Un email de confirmation a été envoyé à lea@example.com/)).closest('[role=status]')).not.toBeNull()
    expect(body).toEqual({ email: 'lea@example.com', password: 'a-long-password', accepted_terms: true })
    expect(screen.getByRole('button', { name: 'Renvoyer le mail de confirmation' })).toBeInTheDocument()
  })

  it('signale un compte déjà existant', async () => {
    server.use(http.post(registerUrl, () => HttpResponse.json({ error: 'email_taken', message: 'dev' }, { status: 409 })))
    renderRoute('/register')
    await fillForm()
    expect(await screen.findByRole('alert')).toHaveTextContent('déjà utilisé')
  })

  it('bloque le bouton après trop de tentatives', async () => {
    server.use(http.post(registerUrl, () => new HttpResponse(null, { status: 429, headers: { 'Retry-After': '45' } })))
    renderRoute('/register')
    await fillForm()
    expect(await screen.findByRole('alert')).toHaveTextContent('Réessaie dans 45 s.')
    expect(screen.getByRole('button', { name: 'Créer mon compte' })).toBeDisabled()
  })

  it('distingue un serveur injoignable', async () => {
    server.use(http.post(registerUrl, () => HttpResponse.error()))
    renderRoute('/register')
    await fillForm()
    expect(await screen.findByRole('alert')).toHaveTextContent('Impossible de joindre le serveur.')
  })

  it('traite un 502 du proxy comme un serveur injoignable', async () => {
    server.use(http.post(registerUrl, () => new HttpResponse(null, { status: 502 })))
    renderRoute('/register')
    await fillForm()
    expect(await screen.findByRole('alert')).toHaveTextContent('Impossible de joindre le serveur.')
  })

  it('exige les conditions avant de créer un compte avec Google', async () => {
    const user = userEvent.setup()
    renderRoute('/register')
    await user.click(screen.getByRole('button', { name: 'Continuer avec Google' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu dois accepter les conditions')
    expect(redirectTo).not.toHaveBeenCalled()
  })

  it('transmet les conditions acceptées à Google', async () => {
    let query = ''
    server.use(
      http.get('*/api/auth/oidc/google/authorize', ({ request }) => {
        query = new URL(request.url).search
        return HttpResponse.json({ url: 'https://accounts.google.com/x' })
      }),
    )
    const user = userEvent.setup()
    renderRoute('/register')
    await user.click(screen.getByRole('checkbox', { name: /J'accepte les conditions/ }))
    await user.click(screen.getByRole('button', { name: 'Continuer avec Google' }))
    await vi.waitFor(() => expect(redirectTo).toHaveBeenCalledWith('https://accounts.google.com/x'))
    expect(query).toBe('?client=web&accepted_terms=true')
  })

  it('mène à la connexion', async () => {
    const user = userEvent.setup()
    const { router } = renderRoute('/register')
    await user.click(await screen.findByRole('link', { name: 'Se connecter' }))
    expect(router.state.location.pathname).toBe('/login')
  })

  it("n'a pas de violation axe", async () => {
    const { container } = renderRoute('/register')
    await screen.findByRole('heading', { level: 1 })
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
    expect(results.violations).toEqual([])
  })
})
