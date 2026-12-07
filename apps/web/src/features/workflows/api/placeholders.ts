// ============================================================================================
// DONNÉES D'EXEMPLE - À REMPLACER par les vraies données du back.
// Le contrat openapi.yaml ne fournit pas encore :
//   - les statistiques des 7 derniers jours (nombre d'exécutions, taux de réussite) ;
//   - le nombre d'étapes et la dernière exécution dans la liste des workflows (WorkflowSummary).
// Ces valeurs ne sont affichées qu'avec la fausse API de dev (VITE_MOCK_API=true) ; ailleurs, l'écran
// affiche « - ». Quand le back ajoutera ces champs, supprimer ce fichier et lire la réponse de l'API.
// ============================================================================================

export type StepsSummary = { reactions: number; hasCondition: boolean }
export type LastRun = { status: 'running' | 'success' | 'failed'; startedAt: string }

const isMockApi = import.meta.env.DEV && import.meta.env.VITE_MOCK_API === 'true'

export const placeholderStats = isMockApi ? { runsLast7Days: 41, successRate: 0.93 } : null

const placeholderSteps: Record<string, StepsSummary> = {
  '10000000-0000-4000-8000-000000000001': { reactions: 4, hasCondition: true },
  '10000000-0000-4000-8000-000000000002': { reactions: 1, hasCondition: false },
  '10000000-0000-4000-8000-000000000003': { reactions: 1, hasCondition: false },
  '10000000-0000-4000-8000-000000000004': { reactions: 1, hasCondition: false },
}

const placeholderLastRuns: Record<string, LastRun> = {
  '10000000-0000-4000-8000-000000000001': { status: 'success', startedAt: '2026-12-07T17:48:00Z' },
  '10000000-0000-4000-8000-000000000002': { status: 'success', startedAt: '2026-12-07T16:50:00Z' },
  '10000000-0000-4000-8000-000000000003': { status: 'failed', startedAt: '2026-12-07T08:00:00Z' },
}

export function placeholderStepsFor(workflowId: string) {
  return isMockApi ? placeholderSteps[workflowId] : undefined
}

export function placeholderLastRunFor(workflowId: string) {
  return isMockApi ? placeholderLastRuns[workflowId] : undefined
}
// ============================================================================================
// FIN DES DONNÉES D'EXEMPLE
// ============================================================================================
