import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'

export type WorkflowSummary = components['schemas']['WorkflowSummary']

export const workflowKeys = {
  all: ['workflows'] as const,
  list: () => [...workflowKeys.all, 'list'] as const,
}

export function useWorkflows() {
  return useQuery({
    queryKey: workflowKeys.list(),
    queryFn: () => apiFetch<WorkflowSummary[]>('/workflows'),
  })
}
