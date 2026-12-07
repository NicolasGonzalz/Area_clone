import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'

type RegisterInput = components['schemas']['RegisterInput']
type User = components['schemas']['User']

function register(input: RegisterInput) {
  return apiFetch<User>('/auth/register', { method: 'POST', body: JSON.stringify(input) })
}

export function useRegister() {
  return useMutation({ mutationFn: register })
}
