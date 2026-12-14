import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'
import { downloadJson } from '../lib/download'
import { createTemplate, templateFileName } from '../model/template'
import type { WorkflowInput } from '../model/template'
import { workflowKeys } from './useWorkflows'

type Workflow = components['schemas']['Workflow']

async function exportWorkflow(id: string) {
  const workflow = await apiFetch<Workflow>(`/workflows/${id}`)
  downloadJson(templateFileName(workflow.name), await createTemplate(workflow))
}

export function useExportWorkflow() {
  return useMutation({ mutationFn: exportWorkflow })
}

function importWorkflow(input: WorkflowInput) {
  return apiFetch<Workflow>('/workflows', { method: 'POST', body: JSON.stringify(input) })
}

export function useImportWorkflow() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: importWorkflow,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: workflowKeys.all }),
  })
}
