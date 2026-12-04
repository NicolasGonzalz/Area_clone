import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'

type Credentials = components['schemas']['Credentials']
type User = components['schemas']['User']

function register(input: Credentials) {
  return apiFetch<User>('/auth/register', { method: 'POST', body: JSON.stringify(input) })
}

export function useRegister() {
  return useMutation({ mutationFn: register })
}
