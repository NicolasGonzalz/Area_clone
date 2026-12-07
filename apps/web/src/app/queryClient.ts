import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import type { QueryClientConfig } from '@tanstack/react-query'
import { ApiError } from '../shared/api/client'
import { authKeys } from '../features/auth/api/useMe'

function isUnauthorized(error: Error) {
  return error instanceof ApiError && error.status === 401
}

export function createQueryClient(config: QueryClientConfig = {}) {
  const onUnauthorized = (error: Error, queryKey?: readonly unknown[]) => {
    if (!isUnauthorized(error) || queryKey?.[0] === authKeys.me[0]) return
    void queryClient.resetQueries({ queryKey: authKeys.me })
  }

  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error, query) => onUnauthorized(error, query.queryKey) }),
    mutationCache: new MutationCache({ onError: (error) => onUnauthorized(error) }),
    defaultOptions: {
      queries: {
        retry: (failureCount, error) => !(error instanceof ApiError && error.status < 500) && failureCount < 2,
      },
      ...config.defaultOptions,
    },
  })
  return queryClient
}
