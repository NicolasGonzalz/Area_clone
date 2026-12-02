import type { TFunction } from 'i18next'
import { ApiError, NetworkError } from './client'

export function apiErrorMessage(error: Error, t: TFunction) {
  if (error instanceof NetworkError) return t('errors.network')
  if (error instanceof ApiError && error.status === 429) {
    return error.retryAfter
      ? t('errors.tooManyRequestsIn', { seconds: error.retryAfter })
      : t('errors.tooManyRequests')
  }
  return t('errors.unknown')
}
