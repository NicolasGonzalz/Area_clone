import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'
import { authKeys } from './useMe'

type Credentials = components['schemas']['Credentials']

function login(input: Credentials) {
  return apiFetch<void>('/auth/login', { method: 'POST', body: JSON.stringify(input) })
}

export function useLogin() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: login,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.me }),
  })
}
