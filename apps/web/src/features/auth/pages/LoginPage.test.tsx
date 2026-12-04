import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import axe from 'axe-core'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'
import { getSession } from '../../../shared/auth/session'
import { redirectTo } from '../../../shared/lib/redirect'

vi.mock('../../../shared/lib/redirect', () => ({ redirectTo: vi.fn() }))

const loginUrl = '*/api/auth/login'
const errorBody = (error: string, details?: { path: string; message: string }[]) => ({ error, message: 'dev message', details })

async function submitLogin() {
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'Adresse email' }), 'lea@example.com')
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
    server.use(http.post(loginUrl, () => HttpResponse.json(errorBody('invalid_credentials'), { status: 401 })))
    renderRoute('/login')
    await submitLogin()

    expect(await screen.findByRole('alert')).toHaveTextContent('Identifiants incorrects.')
  })

  it("demande de confirmer l'email avant de se connecter", async () => {
    server.use(http.post(loginUrl, () => HttpResponse.json(errorBody('email_not_verified'), { status: 403 })))
    renderRoute('/login')
    await submitLogin()

    expect(await screen.findByRole('alert')).toHaveTextContent("n'est pas encore confirmée")
  })

  it('affiche les erreurs du serveur sur le bon champ', async () => {
    server.use(
      http.post(loginUrl, () =>
        HttpResponse.json(errorBody('invalid_request', [{ path: 'body/email', message: 'must match format' }]), { status: 400 }),
      ),
    )
    renderRoute('/login')
    await submitLogin()

    expect(await screen.findByRole('alert')).toHaveTextContent('Certains champs ne sont pas valides.')
    expect(screen.getByRole('textbox', { name: 'Adresse email' })).toHaveAccessibleDescription("Cette valeur n'est pas acceptée.")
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

  it('garde la session, envoie le jeton et affiche les workflows', async () => {
    let authorization: string | null = null
    server.use(
      http.post(loginUrl, () => HttpResponse.json({ token: 'session-token', expires_at: '2099-01-01T00:00:00Z' })),
      http.get('*/api/workflows', ({ request }) => {
        authorization = request.headers.get('Authorization')
        return HttpResponse.json([])
      }),
    )
    const { router } = renderRoute('/login')
    await submitLogin()

    await waitFor(() => expect(router.state.location.pathname).toBe('/workflows'))
    expect(await screen.findByText("Tu n'as encore aucun workflow.")).toBeInTheDocument()
    expect(authorization).toBe('Bearer session-token')
    expect(getSession()?.token).toBe('session-token')
  })

  describe('connexion simulée (VITE_FAKE_AUTH)', () => {
    afterEach(() => vi.unstubAllEnvs())

    it('connecte sans appeler le serveur', async () => {
      vi.stubEnv('VITE_FAKE_AUTH', 'true')
      let called = false
      server.use(
        http.post(loginUrl, () => {
          called = true
          return HttpResponse.error()
        }),
        http.get('*/api/workflows', () => HttpResponse.json([])),
      )
      const { router } = renderRoute('/login')
      await submitLogin()

      await waitFor(() => expect(router.state.location.pathname).toBe('/workflows'))
      expect(called).toBe(false)
    })
  })

  it("redirige vers Google avec l'URL donnée par le serveur", async () => {
    server.use(http.get('*/api/auth/oidc/google/authorize', () => HttpResponse.json({ url: 'https://accounts.google.com/o/oauth2/auth?x=1' })))
    const user = userEvent.setup()
    renderRoute('/login')
    await user.click(screen.getByRole('button', { name: 'Continuer avec Google' }))

    await waitFor(() => expect(redirectTo).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/auth?x=1'))
  })

  it("redirige vers GitHub avec l'URL donnée par le serveur", async () => {
    server.use(http.get('*/api/auth/oidc/github/authorize', () => HttpResponse.json({ url: 'https://github.com/login/oauth/authorize?x=1' })))
    const user = userEvent.setup()
    renderRoute('/login')
    await user.click(screen.getByRole('button', { name: 'Continuer avec GitHub' }))

    await waitFor(() => expect(redirectTo).toHaveBeenCalledWith('https://github.com/login/oauth/authorize?x=1'))
  })

  it('affiche une erreur si le serveur refuse la connexion GitHub', async () => {
    server.use(
      http.get('*/api/auth/oidc/github/authorize', () =>
        HttpResponse.json({ error: 'invalid_request', message: 'dev' }, { status: 400 }),
      ),
    )
    const user = userEvent.setup()
    renderRoute('/login')
    await user.click(screen.getByRole('button', { name: 'Continuer avec GitHub' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Certains champs ne sont pas valides.')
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

  it('renvoie vers la connexion si on ouvre les workflows sans être connecté', async () => {
    const { router } = renderRoute('/workflows')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('mène à la page de création de compte', async () => {
    const user = userEvent.setup()
    const { router } = renderRoute('/login')
    await user.click(screen.getByRole('link', { name: 'Créer un compte' }))

    expect(router.state.location.pathname).toBe('/register')
    expect(await screen.findByRole('heading', { name: 'Crée ton compte' })).toBeInTheDocument()
  })
})
