import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'

type Credentials = components['schemas']['Credentials']
type Session = components['schemas']['Session']

function login(input: Credentials) {
  return apiFetch<Session>('/auth/login', { method: 'POST', body: JSON.stringify(input) })
}

export function useLogin() {
  return useMutation({ mutationFn: login })
}
