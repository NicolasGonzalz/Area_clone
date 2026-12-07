import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import { workflowKeys } from './useWorkflows'
import type { WorkflowSummary } from './useWorkflows'

type ToggleInput = { id: string; enabled: boolean }

function toggleWorkflow({ id, enabled }: ToggleInput) {
  return apiFetch<WorkflowSummary>(`/workflows/${id}/${enabled ? 'enable' : 'disable'}`, { method: 'POST' })
}

export function useToggleWorkflow() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: toggleWorkflow,
    onSuccess: (updated) => {
      queryClient.setQueryData<WorkflowSummary[]>(workflowKeys.list(), (list) =>
        list?.map((workflow) => (workflow.id === updated.id ? updated : workflow)),
      )
    },
  })
}
