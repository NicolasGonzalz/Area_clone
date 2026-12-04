import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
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
    expect(document.title).toBe("Confirmation de l'email – AREA")
  })

  it('explique un lien expiré ou invalide', async () => {
    server.use(http.post(verifyUrl, () => HttpResponse.json({ error: 'token_invalid', message: 'dev' }, { status: 422 })))
    renderRoute('/verify-email?token=old')

    expect(await screen.findByText(/n'est pas valide ou a expiré/)).toHaveAttribute('role', 'status')
  })

  it("n'appelle pas le serveur sans jeton", async () => {
    renderRoute('/verify-email')
    expect(await screen.findByRole('status')).toHaveTextContent('incomplet')
  })
})
