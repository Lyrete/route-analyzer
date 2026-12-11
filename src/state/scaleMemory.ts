/**
 * Remembers the original scale chosen for each map in localStorage, so reopening a map
 * suggests it again. Maps are identified by the PDF's own ID (see `mapKey`), so renamed
 * copies match and unrelated files with a reused name don't. Storage problems never break the app.
 */

const KEY = 'route-analyzer:scales:v2'
const MAX_ENTRIES = 100

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

interface Entry {
  scale: number
  usedAt: number
  /** File name when last used (for reading the stored data only). */
  name?: string
}

/**
 * Identity of a map: pdf.js's document fingerprint (from the PDF's permanent /ID, or a hash
 * of the file's start), falling back to the file name.
 */
export function mapKey(fingerprint: string | null | undefined, fileName: string): string {
  return fingerprint ? `id:${fingerprint}` : `name:${fileName}`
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
    for (const [key, e] of Object.entries(data as Record<string, Partial<Entry>>)) {
      if (e && validScale(e.scale)) {
        entries[key] = { scale: e.scale, usedAt: Number(e.usedAt) || 0, name: e.name }
      }
    }
    return entries
  } catch {
    return {}
  }
}

/** The scale last chosen for the map with this `mapKey`, or null. */
export function recallScale(key: string, storage: StorageLike | null = defaultStorage()): number | null {
  if (!storage) return null
  return read(storage)[key]?.scale ?? null
}

/** Remembers `scale` for the map with this `mapKey`; keeps the most recently used maps only. */
export function rememberScale(
  key: string,
  scale: number,
  fileName?: string,
  storage: StorageLike | null = defaultStorage(),
) {
  if (!storage || !validScale(scale)) return
  try {
    const entries = read(storage)
    entries[key] = { scale, usedAt: Date.now(), name: fileName }
    const kept = Object.entries(entries)
      .sort((a, b) => b[1].usedAt - a[1].usedAt)
      .slice(0, MAX_ENTRIES)
    storage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // Storage full or unavailable: not worth bothering the user.
  }
}
