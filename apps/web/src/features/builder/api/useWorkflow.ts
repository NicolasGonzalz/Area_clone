import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { Workflow, WorkflowInput } from '../model/draft'

const builderKeys = {
  detail: (id: string) => ['workflows', 'detail', id] as const,
  lists: ['workflows', 'list'] as const,
}

export function useWorkflow(id: string | undefined) {
  return useQuery({
    queryKey: builderKeys.detail(id ?? 'new'),
    queryFn: () => apiFetch<Workflow>(`/workflows/${id}`),
    enabled: Boolean(id),
  })
}

type SaveInput = { id?: string; input: WorkflowInput }

function saveWorkflow({ id, input }: SaveInput) {
  return apiFetch<Workflow>(id ? `/workflows/${id}` : '/workflows', {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(input),
  })
}

export function useSaveWorkflow() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: saveWorkflow,
    onSuccess: (workflow) => {
      queryClient.setQueryData(builderKeys.detail(workflow.id), workflow)
      void queryClient.invalidateQueries({ queryKey: builderKeys.lists })
    },
  })
}

function deleteWorkflow(id: string) {
  return apiFetch<void>(`/workflows/${id}`, { method: 'DELETE' })
}

export function useDeleteWorkflow() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteWorkflow,
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: builderKeys.detail(id) })
      void queryClient.invalidateQueries({ queryKey: builderKeys.lists })
    },
  })
}
