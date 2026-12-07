import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'
import { connectionKeys } from '../../../shared/catalog/useConnections'
import { redirectTo } from '../../../shared/lib/redirect'

type AuthorizationUrl = components['schemas']['AuthorizationUrl']

async function connectService(serviceId: string) {
  const { url } = await apiFetch<AuthorizationUrl>(`/connections/${serviceId}/authorize`)
  redirectTo(url)
}

function disconnectService(serviceId: string) {
  return apiFetch<void>(`/connections/${serviceId}`, { method: 'DELETE' })
}

export function useConnectService() {
  return useMutation({ mutationFn: connectService })
}

export function useDisconnectService() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: disconnectService,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: connectionKeys.all }),
  })
}
