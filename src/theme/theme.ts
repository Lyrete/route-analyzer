/**
 * Light / dark UI theme. Follows the system until the user picks one with the toggle; the
 * choice is kept in localStorage. Only the UI is themed: the map stays a white paper map.
 * index.html applies the same logic before first paint to avoid a flash.
 */

export type Theme = 'light' | 'dark'
export type ThemePreference = Theme | 'system'

export const THEME_STORAGE_KEY = 'route-analyzer:theme'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export function resolveTheme(preference: ThemePreference, systemDark: boolean): Theme {
  if (preference === 'system') return systemDark ? 'dark' : 'light'
  return preference
}

export function readPreference(storage: StorageLike | null = defaultStorage()): ThemePreference {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

// --- Browser store (read with useSyncExternalStore) ---

const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null
let preference: ThemePreference = readPreference()
const listeners = new Set<() => void>()

export const getTheme = (): Theme => resolveTheme(preference, media?.matches ?? false)

function apply() {
  const theme = getTheme()
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
  for (const listener of listeners) listener()
}

export function setPreference(next: ThemePreference) {
  preference = next
  try {
    if (next === 'system') localStorage.removeItem(THEME_STORAGE_KEY)
    else localStorage.setItem(THEME_STORAGE_KEY, next)
  } catch {
    // Not persisted; still applies for this session.
  }
  apply()
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Following the system: react to OS theme changes while the app is open.
media?.addEventListener('change', () => {
  if (preference === 'system') apply()
})
if (typeof document !== 'undefined') apply()
