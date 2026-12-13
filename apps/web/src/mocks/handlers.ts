// FAUSSE API DE DÉVELOPPEMENT (VITE_MOCK_API=true) - À SUPPRIMER quand le back implémente ces routes.
// Ne répond qu'aux routes que le serveur n'a pas encore. Toutes les autres partent vers le vrai back.
// Retirer chaque handler dès que la route correspondante existe côté serveur.
import { bypass, http, HttpResponse } from 'msw'

const api = (path: string) => `*/api${path}`

export const handlers = [
  // DELETE /me n'est pas encore dans le contrat : on ferme au moins la vraie session.
  http.delete(api('/me'), async ({ request }) => {
    await fetch(bypass(new URL('/api/auth/logout', request.url), { method: 'POST' }))
    return new HttpResponse(null, { status: 204 })
  }),
]
