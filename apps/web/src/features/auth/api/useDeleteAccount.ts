import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '../../../shared/api/client'

// ROUTE À AJOUTER AU CONTRAT - `DELETE /me` n'existe pas encore dans openapi.yaml.
// Le back doit la créer (suppression des données et révocation des accès aux services), puis
// régénérer les types avec `npm run gen:api`.
function deleteAccount() {
  return apiFetch<void>('/me', { method: 'DELETE' })
}

export function useDeleteAccount() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteAccount,
    onSuccess: () => queryClient.clear(),
  })
}
