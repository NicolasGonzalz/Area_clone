const baseUrl = import.meta.env.VITE_API_URL ?? '/api/v1'
const timeoutMs = 10_000
const unreachableStatuses = [502, 503, 504]

export class ApiError extends Error {
  status: number
  retryAfter?: number

  constructor(status: number, retryAfter?: number) {
    super(`HTTP ${status}`)
    this.status = status
    this.retryAfter = retryAfter
  }
}

export class NetworkError extends Error {}

export function apiUrl(path: string) {
  return new URL(`${baseUrl}${path}`, window.location.origin).toString()
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(apiUrl(path), {
      ...init,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...init.headers },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new NetworkError('Server unreachable')
  }

  if (unreachableStatuses.includes(response.status)) throw new NetworkError('Server unreachable')
  if (!response.ok) {
    const retryAfter = Number(response.headers.get('Retry-After')) || undefined
    throw new ApiError(response.status, retryAfter)
  }
  const body = await response.text()
  return (body ? JSON.parse(body) : undefined) as T
}
