import { useSyncExternalStore } from 'react'

export const themes = ['system', 'light', 'dark'] as const
export type Theme = (typeof themes)[number]
export type ResolvedTheme = 'light' | 'dark'

const storageKey = 'area.theme'
const darkQuery = '(prefers-color-scheme: dark)'
const listeners = new Set<() => void>()

function readStoredTheme(): Theme {
  try {
    const saved = localStorage.getItem(storageKey)
    return themes.includes(saved as Theme) ? (saved as Theme) : 'system'
  } catch {
    return 'system'
  }
}

let current: Theme = readStoredTheme()

function systemTheme(): ResolvedTheme {
  return window.matchMedia?.(darkQuery).matches ? 'dark' : 'light'
}

export function resolvedTheme(): ResolvedTheme {
  return current === 'system' ? systemTheme() : current
}

function apply() {
  document.documentElement.dataset.theme = resolvedTheme()
  listeners.forEach((listener) => listener())
}

export function setTheme(theme: Theme) {
  current = theme
  try {
    localStorage.setItem(storageKey, theme)
  } catch {
    return apply()
  }
  apply()
}

export function initTheme() {
  apply()
  window.matchMedia?.(darkQuery).addEventListener?.('change', () => {
    if (current === 'system') apply()
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, () => current)
  const resolved = useSyncExternalStore(subscribe, resolvedTheme)
  return { theme, resolved, setTheme }
}
