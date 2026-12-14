import { useMutation } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'

type ResendVerification = components['schemas']['ResendVerification']

function resendVerification(input: ResendVerification) {
  return apiFetch<void>('/auth/resend-verification', { method: 'POST', body: JSON.stringify(input) })
}

export function useResendVerification() {
  return useMutation({ mutationFn: resendVerification })
}
