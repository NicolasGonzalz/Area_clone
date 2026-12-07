import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '../api/client'
import type { components } from '../api/schema'

export type Connection = components['schemas']['Connection']

export const connectionKeys = {
  all: ['connections'] as const,
}

export function useConnections() {
  return useQuery({
    queryKey: connectionKeys.all,
    queryFn: () => apiFetch<Connection[]>('/connections'),
  })
}
