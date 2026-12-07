import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components, paths } from '../../../shared/api/schema'
import { redirectTo } from '../../../shared/lib/redirect'

export type LoginProvider = paths['/auth/oidc/{provider}/authorize']['get']['parameters']['path']['provider']
type AuthorizationUrl = components['schemas']['AuthorizationUrl']

type OidcLoginInput = {
  provider: LoginProvider
  acceptedTerms?: boolean
}

async function startOidcLogin({ provider, acceptedTerms }: OidcLoginInput) {
  const query = new URLSearchParams({ client: 'web' })
  if (acceptedTerms) query.set('accepted_terms', 'true')
  const { url } = await apiFetch<AuthorizationUrl>(`/auth/oidc/${provider}/authorize?${query}`)
  redirectTo(url)
}

export function useOidcLogin() {
  return useMutation({ mutationFn: startOidcLogin })
}
