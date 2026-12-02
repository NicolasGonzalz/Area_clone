import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'

export type RegisterInput = {
  username: string
  email: string
  password: string
  acceptedTerms: boolean
}

function register(input: RegisterInput) {
  return apiFetch<void>('/auth/register', { method: 'POST', body: JSON.stringify(input) })
}

export function useRegister() {
  return useMutation({ mutationFn: register })
}
