import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'
import type { components } from '../../../shared/api/schema'
import type { WorkflowSummary } from './useWorkflows'

export type Run = components['schemas']['Run']
export type RunDetail = components['schemas']['RunDetail']

const pageSize = 20
const statsPageSize = 100
const weekMs = 7 * 24 * 60 * 60 * 1000

export const runKeys = {
  all: ['runs'] as const,
  list: (workflowId: string) => [...runKeys.all, 'list', workflowId] as const,
  recent: (workflowId: string) => [...runKeys.all, 'recent', workflowId] as const,
  detail: (runId: string) => [...runKeys.all, 'detail', runId] as const,
}

function listRuns(workflowId: string, limit: number, before?: string) {
  const query = new URLSearchParams({ limit: String(limit) })
  if (before) query.set('before', before)
  return apiFetch<Run[]>(`/workflows/${workflowId}/runs?${query}`)
}

async function listRecentRuns(workflowId: string) {
  const since = Date.now() - weekMs
  const runs: Run[] = []
  let page = await listRuns(workflowId, statsPageSize)
  runs.push(...page)
  while (page.length === statsPageSize && Date.parse(page[page.length - 1].started_at) >= since) {
    page = await listRuns(workflowId, statsPageSize, page[page.length - 1].started_at)
    runs.push(...page)
  }
  return { latest: runs[0] ?? null, lastWeek: runs.filter((run) => Date.parse(run.started_at) >= since) }
}

export function useWorkflowRuns(workflowId: string) {
  return useInfiniteQuery({
    queryKey: runKeys.list(workflowId),
    queryFn: ({ pageParam }) => listRuns(workflowId, pageSize, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => (lastPage.length === pageSize ? lastPage[lastPage.length - 1].started_at : undefined),
  })
}

export function useRun(runId: string, enabled: boolean) {
  return useQuery({
    queryKey: runKeys.detail(runId),
    queryFn: () => apiFetch<RunDetail>(`/runs/${runId}`),
    enabled,
  })
}

export type RecentRuns = Awaited<ReturnType<typeof listRecentRuns>>

export function useRecentRuns(workflows: WorkflowSummary[]) {
  return useQueries({
    queries: workflows.map((workflow) => ({
      queryKey: runKeys.recent(workflow.id),
      queryFn: () => listRecentRuns(workflow.id),
    })),
    combine: (results) => ({
      byWorkflow: new Map(workflows.map((workflow, index) => [workflow.id, results[index]])),
      lastWeek: results.flatMap((result) => result.data?.lastWeek ?? []),
      isReady: results.every((result) => result.isSuccess),
    }),
  })
}
