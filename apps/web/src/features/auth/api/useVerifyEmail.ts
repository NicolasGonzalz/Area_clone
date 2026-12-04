import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'

type VerifyEmail = components['schemas']['VerifyEmail']

function verifyEmail(input: VerifyEmail) {
  return apiFetch<void>('/auth/verify-email', { method: 'POST', body: JSON.stringify(input) })
}

export function useVerifyEmail() {
  return useMutation({ mutationFn: verifyEmail })
}
