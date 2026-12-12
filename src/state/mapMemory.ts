/**
 * Remembers, per map, what was found or chosen for it in localStorage: the original scale and,
 * per page, the map standard and contour interval. Reopening a map reuses them instead of
 * asking or analysing again. Maps are identified by the PDF's own ID (see `mapKey`), so renamed
 * copies match and unrelated files with a reused name don't. Storage problems never break the app.
 */
import { MAP_STANDARD_IDS, type MapStandardId, type StandardSource } from '@/geo/standards'

const KEY = 'route-analyzer:scales:v2'
const MAX_ENTRIES = 100

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

/** What was recognised or chosen for one page of a map. */
export interface PageMemory {
  standard: MapStandardId
  source: StandardSource
  /** Why the standard was recognised (colour recognition only). */
  evidence?: string
  contourInterval: number
}

interface Entry {
  scale?: number
  usedAt: number
  /** File name when last used (for reading the stored data only). */
  name?: string
  /** By page number. */
  pages?: Record<string, PageMemory>
}

const SOURCES: readonly StandardSource[] = ['text', 'colours', 'scale', 'user']

/**
 * Identity of a map: pdf.js's document fingerprint (from the PDF's permanent /ID, or a hash
 * of the file's start), falling back to the file name.
 */
export function mapKey(fingerprint: string | null | undefined, fileName: string): string {
  return fingerprint ? `id:${fingerprint}` : `name:${fileName}`
}

const validScale = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

function validPage(p: unknown): p is PageMemory {
  if (!p || typeof p !== 'object') return false
  const m = p as Partial<PageMemory>
  return (
    MAP_STANDARD_IDS.includes(m.standard as MapStandardId) &&
    SOURCES.includes(m.source as StandardSource) &&
    validScale(m.contourInterval) &&
    (m.evidence === undefined || typeof m.evidence === 'string')
  )
}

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
      if (!e || typeof e !== 'object') continue
      const pages = Object.fromEntries(
        Object.entries(e.pages && typeof e.pages === 'object' ? e.pages : {}).filter(([, p]) => validPage(p)),
      )
      const hasPages = Object.keys(pages).length > 0
      if (!validScale(e.scale) && !hasPages) continue
      entries[key] = {
        ...(validScale(e.scale) && { scale: e.scale }),
        usedAt: Number(e.usedAt) || 0,
        name: e.name,
        ...(hasPages && { pages }),
      }
    }
    return entries
  } catch {
    return {}
  }
}

/** Updates (or creates) the entry of a map; keeps the most recently used maps only. */
function update(key: string, change: (e: Entry) => Entry, storage: StorageLike | null) {
  if (!storage) return
  try {
    const entries = read(storage)
    entries[key] = change(entries[key] ?? { usedAt: 0 })
    const kept = Object.entries(entries)
      .sort((a, b) => b[1].usedAt - a[1].usedAt)
      .slice(0, MAX_ENTRIES)
    storage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // Storage full or unavailable: not worth bothering the user.
  }
}

/** The scale last chosen for the map with this `mapKey`, or null. */
export function recallScale(key: string, storage: StorageLike | null = defaultStorage()): number | null {
  if (!storage) return null
  return read(storage)[key]?.scale ?? null
}

/** Remembers `scale` for the map with this `mapKey`. */
export function rememberScale(
  key: string,
  scale: number,
  fileName?: string,
  storage: StorageLike | null = defaultStorage(),
) {
  if (!validScale(scale)) return
  update(key, (e) => ({ ...e, scale, usedAt: Date.now(), name: fileName ?? e.name }), storage)
}

/** What was recognised or chosen for a page of the map with this `mapKey`, or null. */
export function recallPage(key: string, pageNumber: number, storage: StorageLike | null = defaultStorage()): PageMemory | null {
  if (!storage) return null
  return read(storage)[key]?.pages?.[pageNumber] ?? null
}

/** Remembers what was recognised or chosen for a page of the map with this `mapKey`. */
export function rememberPage(
  key: string,
  pageNumber: number,
  memory: PageMemory,
  fileName?: string,
  storage: StorageLike | null = defaultStorage(),
) {
  if (!validPage(memory)) return
  update(
    key,
    (e) => ({ ...e, usedAt: Date.now(), name: fileName ?? e.name, pages: { ...e.pages, [pageNumber]: memory } }),
    storage,
  )
}
