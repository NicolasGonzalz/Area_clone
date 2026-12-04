import { useSyncExternalStore } from 'react'

export type Session = {
  token: string
  expiresAt: string
}

let current: Session | null = null
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getSession() {
  return current
}

export function setSession(session: Session) {
  current = session
  notify()
}

export function clearSession() {
  if (!current) return
  current = null
  notify()
}

export function sessionToken() {
  if (current && Date.parse(current.expiresAt) <= Date.now()) clearSession()
  return current?.token
}

export function useSession() {
  return useSyncExternalStore(subscribe, getSession)
}
