import type { components } from './schema'
import { clearSession, sessionToken } from '../auth/session'

export type ApiErrorBody = components['schemas']['Error']
type ErrorDetail = NonNullable<ApiErrorBody['details']>[number]

const baseUrl = import.meta.env.VITE_API_URL ?? '/api'
const timeoutMs = 10_000
const unreachableStatuses = [502, 503, 504]

export class ApiError extends Error {
  status: number
  code?: string
  details: ErrorDetail[]
  retryAfter?: number

  constructor(status: number, body?: Partial<ApiErrorBody>, retryAfter?: number) {
    super(body?.message ?? `HTTP ${status}`)
    this.status = status
    this.code = body?.error
    this.details = body?.details ?? []
    this.retryAfter = retryAfter
  }
}

export class NetworkError extends Error {}

export function apiUrl(path: string) {
  return new URL(`${baseUrl}${path}`, window.location.origin).toString()
}

function parseBody(text: string) {
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = sessionToken()
  let response: Response
  try {
    response = await fetch(apiUrl(path), {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new NetworkError('Server unreachable')
  }

  if (unreachableStatuses.includes(response.status)) throw new NetworkError('Server unreachable')
  const body = parseBody(await response.text())
  if (!response.ok) {
    if (response.status === 401 && token) clearSession()
    const retryAfter = Number(response.headers.get('Retry-After')) || undefined
    throw new ApiError(response.status, body, retryAfter)
  }
  return body as T
}
