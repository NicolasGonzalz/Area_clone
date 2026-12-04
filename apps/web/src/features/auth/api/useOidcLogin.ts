import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components, paths } from '../../../shared/api/schema'
import { redirectTo } from '../../../shared/lib/redirect'

type ContractProvider = paths['/auth/oidc/{provider}/authorize']['get']['parameters']['path']['provider']
export type LoginProvider = ContractProvider | 'github'
type AuthorizationUrl = components['schemas']['AuthorizationUrl']

async function startOidcLogin(provider: LoginProvider) {
  const { url } = await apiFetch<AuthorizationUrl>(`/auth/oidc/${provider}/authorize`)
  redirectTo(url)
}

export function useOidcLogin() {
  return useMutation({ mutationFn: startOidcLogin })
}
