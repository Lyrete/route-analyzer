/**
 * Remembers the original scale chosen for each map (by file name) in localStorage, so
 * reopening a map suggests it again. Storage problems never break the app.
 */

const KEY = 'route-analyzer:scales'
const MAX_ENTRIES = 100

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

interface Entry {
  scale: number
  usedAt: number
}

const validScale = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function read(storage: StorageLike): Record<string, Entry> {
  try {
    const data: unknown = JSON.parse(storage.getItem(KEY) ?? '{}')
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
    const entries: Record<string, Entry> = {}
    for (const [name, e] of Object.entries(data as Record<string, Partial<Entry>>)) {
      if (e && validScale(e.scale)) entries[name] = { scale: e.scale, usedAt: Number(e.usedAt) || 0 }
    }
    return entries
  } catch {
    return {}
  }
}

/** The scale last chosen for this file, or null. */
export function recallScale(fileName: string, storage: StorageLike | null = defaultStorage()): number | null {
  if (!storage) return null
  return read(storage)[fileName]?.scale ?? null
}

/** Remembers `scale` for this file; keeps the most recently used maps only. */
export function rememberScale(fileName: string, scale: number, storage: StorageLike | null = defaultStorage()) {
  if (!storage || !validScale(scale)) return
  try {
    const entries = read(storage)
    entries[fileName] = { scale, usedAt: Date.now() }
    const kept = Object.entries(entries)
      .sort((a, b) => b[1].usedAt - a[1].usedAt)
      .slice(0, MAX_ENTRIES)
    storage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // Storage full or unavailable: not worth bothering the user.
  }
}
