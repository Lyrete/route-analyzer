/**
 * Dev only: keeps the open map and everything on it in IndexedDB, and restores it when the
 * page loads, so a full refresh (or a hot reload that falls back to one) doesn't lose test legs.
 */
import { NEXT_PAGE, onViewChanged, setPendingView, snapshotCurrentView, type ViewSnapshot } from '@/map/viewHandoff'
import type { MapStandardId, StandardSource } from '@/geo/standards'
import { type Control, type EditSnapshot, FREE_LEG, type MapState, type Route, type Tool, useMapStore } from '@/state/store'

const DB = 'route-analyzer-dev'
const STORE = 'state'
const KEY = 'session'
const SAVE_DELAY_MS = 300

interface Session {
  file: File
  pageNumber: number
  originalScale: number
  targetScale: number | null
  /** Missing in sessions saved before map standards. */
  mapStandard?: MapStandardId
  mapStandardSource?: StandardSource
  contourInterval?: number
  tool: Tool
  content: EditSnapshot
  past: EditSnapshot[]
  future: EditSnapshot[]
  view: ViewSnapshot | null
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

function sessionOf(s: MapState): Session | null {
  if (!s.file || !s.page) return null
  return {
    file: s.file,
    pageNumber: s.pageNumber,
    originalScale: s.originalScale,
    targetScale: s.targetScale,
    mapStandard: s.mapStandard,
    mapStandardSource: s.mapStandardSource,
    contourInterval: s.contourInterval,
    tool: s.tool,
    content: {
      controls: s.controls,
      freeLeg: s.freeLeg,
      selectedLeg: s.selectedLeg,
      routes: s.routes,
      legHeights: s.legHeights,
      measurements: s.measurements,
    },
    past: s.past,
    future: s.future,
    view: snapshotCurrentView(),
  }
}

/** State that, when changed, is worth saving. */
const WATCHED = [
  'file',
  'page',
  'originalScale',
  'targetScale',
  'mapStandard',
  'contourInterval',
  'tool',
  'controls',
  'freeLeg',
  'selectedLeg',
  'routes',
  'legHeights',
  'measurements',
  'past',
  'future',
] as const satisfies (keyof MapState)[]

/** Sessions saved before courses: one leg (`controls` + `leg`), routes without leg ids. */
interface LegacyContent {
  controls: Control[]
  leg: { startId: string | null; endId: string | null }
  routes: Omit<Route, 'fromId' | 'toId'>[]
  measurements: EditSnapshot['measurements']
}

/** Turns a legacy session's leg into the free leg; its undo history is dropped. */
function migrate(session: Session): Session {
  const content = session.content as EditSnapshot | LegacyContent
  // Sessions saved before leg heights existed lack them.
  if (!('leg' in content)) return { ...session, content: { ...content, legHeights: content.legHeights ?? {} } }
  const find = (id: string | null) => content.controls.find((c) => c.id === id) ?? null
  const start = find(content.leg.startId)
  const end = find(content.leg.endId)
  return {
    ...session,
    content: {
      controls: [],
      freeLeg: { start, end },
      selectedLeg: FREE_LEG,
      routes: start && end ? content.routes.map((r) => ({ ...r, fromId: start.id, toId: end.id })) : [],
      legHeights: {},
      measurements: content.measurements,
    },
    past: [],
    future: [],
  }
}

async function restore() {
  const saved = await withStore<Session | undefined>('readonly', (store) => store.get(KEY))
  if (!saved) return
  const session = migrate(saved)
  const { openFile, setPage } = useMapStore.getState()
  // MapView shows a pending view instead of fitting the page; queue it for the right page.
  const onFirstPage = session.pageNumber === 1
  if (onFirstPage) setPendingView(session.view, NEXT_PAGE)
  await openFile(session.file, { promptScale: false })
  if (!onFirstPage) {
    setPendingView(session.view, NEXT_PAGE)
    await setPage(session.pageNumber)
  }
  useMapStore.setState({
    ...session.content,
    past: session.past,
    future: session.future,
    originalScale: session.originalScale,
    targetScale: session.targetScale,
    // Otherwise keep what loading the page guessed.
    ...(session.mapStandard && { mapStandard: session.mapStandard, mapStandardSource: session.mapStandardSource ?? 'user' }),
    ...(session.contourInterval != null && { contourInterval: session.contourInterval }),
    tool: session.tool,
  })
}

export async function startDevPersistence() {
  try {
    await restore()
  } catch (e) {
    console.warn('Dev session restore failed', e)
  }

  // Saving starts after the restore, so a half-restored state never overwrites the session.
  let timer: ReturnType<typeof setTimeout> | undefined
  const scheduleSave = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const session = sessionOf(useMapStore.getState())
      if (session) withStore('readwrite', (store) => store.put(session, KEY)).catch(() => {})
    }, SAVE_DELAY_MS)
  }
  useMapStore.subscribe((s, prev) => {
    if (WATCHED.some((k) => s[k] !== prev[k])) scheduleSave()
  })
  onViewChanged(scheduleSave)
}
