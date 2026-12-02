import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import axe from 'axe-core'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'

const loginUrl = '*/api/v1/auth/login'

async function submitLogin() {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText(/nom d'utilisateur/i), 'lea.martin')
  await user.type(screen.getByLabelText(/mot de passe/i), 'not-a-real-password')
  await user.click(screen.getByRole('button', { name: 'Se connecter' }))
}

describe('LoginPage', () => {
  it('redirige / vers la connexion et met à jour le titre', async () => {
    const { router } = renderRoute('/')
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Connecte-toi à tes automatisations')
    expect(router.state.location.pathname).toBe('/login')
    expect(document.title).toBe('Connexion – AREA')
  })

  it('passe toute la page en anglais', async () => {
    const user = userEvent.setup()
    renderRoute('/login')
    await user.click(screen.getByRole('radio', { name: 'EN' }))

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sign in to your automations')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('en')
    expect(document.title).toBe('Sign in – AREA')
  })

  it('affiche des messages traduits pour les champs vides', async () => {
    const user = userEvent.setup()
    renderRoute('/login')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(await screen.findAllByText('Ce champ est obligatoire.')).toHaveLength(2)
  })

  it('affiche un message neutre si les identifiants sont faux', async () => {
    server.use(http.post(loginUrl, () => new HttpResponse(null, { status: 401 })))
    renderRoute('/login')
    await submitLogin()

    expect(await screen.findByRole('alert')).toHaveTextContent('Identifiants incorrects.')
  })

  it('affiche le délai et bloque le bouton après trop de tentatives', async () => {
    server.use(http.post(loginUrl, () => new HttpResponse(null, { status: 429, headers: { 'Retry-After': '30' } })))
    renderRoute('/login')
    await submitLogin()

    expect(await screen.findByRole('alert')).toHaveTextContent('Réessaie dans 30 s.')
    expect(screen.getByRole('button', { name: 'Se connecter' })).toBeDisabled()
  })

  it('distingue un serveur injoignable', async () => {
    server.use(http.post(loginUrl, () => HttpResponse.error()))
    renderRoute('/login')
    await submitLogin()

    expect(await screen.findByRole('alert')).toHaveTextContent('Impossible de joindre le serveur.')
  })

  it("va vers les workflows quand la connexion réussit", async () => {
    server.use(http.post(loginUrl, () => new HttpResponse(null, { status: 204 })))
    const { router } = renderRoute('/login')
    await submitLogin()

    await waitFor(() => expect(router.state.location.pathname).toBe('/workflows'))
  })

  it("n'a pas de violation axe", async () => {
    const { container } = renderRoute('/login')
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
    expect(results.violations).toEqual([])
  })
})

describe('Routes', () => {
  it('affiche la page 404 pour une URL inconnue', async () => {
    renderRoute('/nimporte-quoi')
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour à la connexion' })).toHaveAttribute('href', '/login')
  })

  it('mène à la page de création de compte', async () => {
    const user = userEvent.setup()
    const { router } = renderRoute('/login')
    await user.click(screen.getByRole('link', { name: 'Créer un compte' }))

    expect(router.state.location.pathname).toBe('/register')
    expect(await screen.findByRole('heading', { name: 'Crée ton compte' })).toBeInTheDocument()
  })
})
