import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'

type Credentials = components['schemas']['Credentials']
type Session = components['schemas']['Session']

const fakeSessionMs = 8 * 60 * 60 * 1000

function login(input: Credentials) {
  if (import.meta.env.DEV && import.meta.env.VITE_FAKE_AUTH === 'true') {
    return Promise.resolve<Session>({
      token: 'dev-fake-token',
      expires_at: new Date(Date.now() + fakeSessionMs).toISOString(),
    })
  }
  return apiFetch<Session>('/auth/login', { method: 'POST', body: JSON.stringify(input) })
}

export function useLogin() {
  return useMutation({ mutationFn: login })
}
