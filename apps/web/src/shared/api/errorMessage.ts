import type { TFunction } from 'i18next'
import { ApiError, NetworkError } from './client'

const translatedCodes = [
  'invalid_request', 'payload_too_large', 'unsupported_media_type', 'invalid_origin', 'internal_error',
  'workflow_invalid', 'workflow_enabled', 'trigger_changed', 'service_not_connected', 'trigger_not_supported',
]

export function apiErrorMessage(error: Error, t: TFunction) {
  if (error instanceof NetworkError) return t('errors.network')
  if (!(error instanceof ApiError)) return t('errors.unknown')
  if (error.status === 429) {
    if (!error.retryAfter) return t('errors.tooManyRequests')
    return error.retryAfter < 60
      ? t('errors.tooManyRequestsIn', { seconds: error.retryAfter })
      : t('errors.tooManyRequestsInMinutes', { minutes: Math.ceil(error.retryAfter / 60) })
  }
  if (error.code && translatedCodes.includes(error.code)) return t(`errors.codes.${error.code}`)
  return t('errors.unknown')
}

export function fieldErrors(error: Error | null, t: TFunction) {
  if (!(error instanceof ApiError)) return {}
  return Object.fromEntries(
    error.details.map((detail) => [detail.path.split(/[/.]/).pop() ?? detail.path, t('validation.invalid')]),
  )
}
