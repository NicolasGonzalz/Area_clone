// ============================================================================================
// DONNÉES D'EXEMPLE - À REMPLACER par les vraies données du back.
// Le contrat openapi.yaml ne fournit pas encore :
//   - les statistiques des 7 derniers jours (nombre d'exécutions, taux de réussite) ;
//   - le nombre d'étapes et la dernière exécution dans la liste des workflows (WorkflowSummary) :
//     ces deux colonnes de Mes AREA affichent « - » en attendant.
// Les statistiques ne sont affichées qu'avec la fausse API de dev (VITE_MOCK_API=true) ; ailleurs, l'écran
// affiche « - ». Quand le back ajoutera ces champs, supprimer ce fichier et lire la réponse de l'API.
// ============================================================================================

const isMockApi = import.meta.env.DEV && import.meta.env.VITE_MOCK_API === 'true'

export const placeholderStats = isMockApi ? { runsLast7Days: 41, successRate: 0.93 } : null
// ============================================================================================
// FIN DES DONNÉES D'EXEMPLE
// ============================================================================================
