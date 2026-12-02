import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'

export type LoginInput = {
  username: string
  password: string
}

function login(input: LoginInput) {
  return apiFetch<void>('/auth/login', { method: 'POST', body: JSON.stringify(input) })
}

export function useLogin() {
  return useMutation({ mutationFn: login })
}
