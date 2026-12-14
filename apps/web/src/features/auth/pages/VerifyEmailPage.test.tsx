import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderRoute } from '../../../test/renderRoute'
import { server } from '../../../test/server'

const verifyUrl = '*/api/auth/verify-email'

describe('VerifyEmailPage', () => {
  it('confirme le compte avec le jeton du lien, une seule fois', async () => {
    const tokens: unknown[] = []
    server.use(
      http.post(verifyUrl, async ({ request }) => {
        tokens.push(await request.json())
        return new HttpResponse(null, { status: 204 })
      }),
    )
    renderRoute('/verify-email?token=abc123')

    expect(await screen.findByText('Ton adresse email est confirmée. Tu peux maintenant te connecter.')).toBeInTheDocument()
    expect(tokens).toEqual([{ token: 'abc123' }])
    expect(document.title).toBe("Confirmation de l'email - AREA")
  })

  it('explique un lien expiré ou invalide', async () => {
    server.use(http.post(verifyUrl, () => HttpResponse.json({ error: 'token_invalid', message: 'dev' }, { status: 422 })))
    renderRoute('/verify-email?token=old')

    expect(await screen.findByText(/n'est pas valide ou a expiré/)).toHaveAttribute('role', 'status')
  })

  it('demande un nouveau lien quand le lien a expiré', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(verifyUrl, () => HttpResponse.json({ error: 'token_invalid', message: 'dev' }, { status: 422 })),
      http.post('*/api/auth/resend-verification', async ({ request }) => {
        bodies.push(await request.json())
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    renderRoute('/verify-email?token=old')

    await user.type(await screen.findByRole('textbox', { name: 'Adresse email du compte' }), 'lea@example.com')
    await user.click(screen.getByRole('button', { name: 'Renvoyer le mail de confirmation' }))

    await waitFor(() => expect(bodies).toEqual([{ email: 'lea@example.com' }]))
    expect(await screen.findByText(/Si un compte non confirmé existe pour lea@example.com/)).toHaveAttribute('role', 'status')
  })

  it('bloque le bouton le temps indiqué par le serveur après trop de demandes', async () => {
    server.use(
      http.post('*/api/auth/resend-verification', () =>
        HttpResponse.json({ error: 'too_many_requests', message: 'dev' }, { status: 429, headers: { 'Retry-After': '600' } }),
      ),
    )
    const user = userEvent.setup()
    renderRoute('/verify-email')

    await user.type(await screen.findByRole('textbox', { name: 'Adresse email du compte' }), 'lea@example.com')
    await user.click(screen.getByRole('button', { name: 'Renvoyer le mail de confirmation' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('10 min')
    expect(screen.getByRole('button', { name: 'Renvoyer le mail de confirmation' })).toBeDisabled()
  })

  it("n'appelle pas le serveur sans jeton", async () => {
    renderRoute('/verify-email')
    expect(await screen.findByText(/incomplet/)).toHaveAttribute('role', 'status')
  })
})
