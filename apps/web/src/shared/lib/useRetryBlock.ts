import { useState } from 'react'
import { ApiError } from '../api/client'

export function useRetryBlock() {
  const [isBlocked, setBlocked] = useState(false)

  const blockAfter = (error: Error) => {
    if (!(error instanceof ApiError) || error.status !== 429 || !error.retryAfter) return
    setBlocked(true)
    setTimeout(() => setBlocked(false), error.retryAfter * 1000)
  }

  return { isBlocked, blockAfter }
}
