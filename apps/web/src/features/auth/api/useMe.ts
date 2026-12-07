import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'

export type User = components['schemas']['User']

export const authKeys = {
  me: ['me'] as const,
}

export function useMe() {
  return useQuery({
    queryKey: authKeys.me,
    queryFn: () => apiFetch<User>('/me'),
    retry: false,
    staleTime: 5 * 60 * 1000,
  })
}
