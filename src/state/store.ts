import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { create } from 'zustand'
import { DEFAULT_SCALE, MM_PER_PT } from '@/geo/scale'
import { analyzePage, type PageAnalysis } from '@/pdf/analyzePage'
import { detectScale, getPageText, type ScaleCandidate } from '@/pdf/detectScale'
import { loadPdf } from '@/pdf/pdfjs'
import { pushSnapshot, redo, undo } from './history'
import { mapKey, recallScale, rememberScale } from './scaleMemory'

export type Tool = 'pan' | 'measure' | 'leg'

/** `opening`: loading the PDF; `analysing`: vector/raster check and scale detection. */
export type LoadingStage = 'opening' | 'analysing'

export interface Measurement {
  id: string
  /** Polyline in page millimetres. */
  coords: number[][]
}

export interface Control {
  id: string
  /** Circle centre in page millimetres. */
  coord: number[]
}

export type LegRole = 'start' | 'end'

export interface Route {
  id: string
  name: string
  color: string
  /** Points between the start and end control, in page millimetres. */
  waypoints: number[][]
}

/** Route colours: distinct from the overprint purple and the measuring tool's rose. */
export const ROUTE_COLORS = ['#2563eb', '#ea580c', '#16a34a', '#0891b2', '#ca8a04', '#7c3aed', '#92400e', '#475569']

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

interface MapState {
  /** The open PDF file (kept so dev mode can restore it after a reload). */
  file: File | null
  fileName: string | null
  doc: PDFDocumentProxy | null
  pageNumber: number
  page: PDFPageProxy | null
  /** Page size in millimetres at the original scale: [width, height]. */
  pageSizeMm: [number, number] | null
  analysis: PageAnalysis | null
  /** Scales found on the page or in the file name, best guess first. */
  scaleCandidates: ScaleCandidate[]
  /** Identity of the open map for remembering its scale (PDF fingerprint, or file name). */
  mapKey: string | null
  /** Original scale the user chose for this map before, if any. */
  rememberedScale: number | null
  /** Ask the user to confirm the original scale (after opening a file). */
  scalePromptOpen: boolean
  loading: boolean
  /** What is being loaded, for the loading indicator. */
  loadingStage: LoadingStage | null
  /** The map is rendering the page image (set by the map view). */
  rendering: boolean
  error: string | null

  /** Scale the PDF is at when printed at 100 %. */
  originalScale: number
  /** Scale to work / print at; null = same as original. */
  targetScale: number | null

  tool: Tool
  measurements: Measurement[]

  /** All controls on the map (a single leg for now; a course later). */
  controls: Control[]
  leg: { startId: string | null; endId: string | null }
  routes: Route[]
  hoveredRouteId: string | null

  /** Undo history of the editable content (controls, leg, routes, measurements). */
  past: EditSnapshot[]
  future: EditSnapshot[]
  /** Incremented on undo/redo, so the map can cancel drawings in progress. */
  historyVersion: number
  /** Map rotated and fitted so the leg runs from bottom (start) to top (finish). */
  legFocused: boolean

  /** `promptScale: false` skips asking for the original scale. */
  openFile: (file: File, opts?: { promptScale?: boolean }) => Promise<void>
  setPage: (pageNumber: number) => Promise<void>
  setOriginalScale: (scale: number) => void
  closeScalePrompt: () => void
  setTargetScale: (scale: number | null) => void
  setTool: (tool: Tool) => void
  setRendering: (rendering: boolean) => void
  addMeasurement: (coords: number[][]) => void
  removeMeasurement: (id: string) => void
  clearMeasurements: () => void

  /** Places (or replaces) the leg's start or end control. */
  placeLegControl: (role: LegRole, coord: number[]) => void
  /** `record: false` for continuous changes after a `checkpoint()` (e.g. while dragging). */
  moveControl: (id: string, coord: number[], opts?: EditOptions) => void
  clearLeg: () => void
  addRoute: (waypoints: number[][]) => void
  updateRouteWaypoints: (id: string, waypoints: number[][]) => void
  renameRoute: (id: string, name: string, opts?: EditOptions) => void
  removeRoute: (id: string) => void
  setHoveredRoute: (id: string | null) => void

  /** Records the current state as an undo step (before a continuous change). */
  checkpoint: () => void
  undo: () => void
  redo: () => void
  setLegFocused: (focused: boolean) => void
}

interface EditOptions {
  record?: boolean
}

/** The editable content covered by undo/redo. */
export interface EditSnapshot {
  controls: Control[]
  leg: { startId: string | null; endId: string | null }
  routes: Route[]
  measurements: Measurement[]
}

const snapshotOf = (s: MapState): EditSnapshot => ({
  controls: s.controls,
  leg: s.leg,
  routes: s.routes,
  measurements: s.measurements,
})

/** Cleared whenever a different page is shown. */
const EMPTY_PAGE_CONTENT = {
  measurements: [],
  controls: [],
  leg: { startId: null, endId: null },
  routes: [],
  hoveredRouteId: null,
  past: [],
  future: [],
  legFocused: false,
} satisfies Partial<MapState>

// Guards against out-of-order async loads when files/pages change quickly.
let loadToken = 0

export const useMapStore = create<MapState>()((set, get) => {
  /** Applies an edit; unless `record` is false, the previous state becomes an undo step. */
  const edit = (update: (s: MapState) => Partial<MapState>, record = true) =>
    set((s) => {
      const changes = update(s)
      return record ? { ...changes, past: pushSnapshot(s.past, snapshotOf(s)), future: [] } : changes
    })

  return {
  file: null,
  fileName: null,
  doc: null,
  pageNumber: 1,
  page: null,
  pageSizeMm: null,
  analysis: null,
  scaleCandidates: [],
  mapKey: null,
  rememberedScale: null,
  scalePromptOpen: false,
  loading: false,
  loadingStage: null,
  rendering: false,
  error: null,
  originalScale: DEFAULT_SCALE,
  targetScale: null,
  tool: 'pan',
  historyVersion: 0,
  ...EMPTY_PAGE_CONTENT,

  openFile: async (file, opts) => {
    const token = ++loadToken
    set({ loading: true, loadingStage: 'opening', error: null })
    try {
      const doc = await loadPdf(file)
      if (token !== loadToken) {
        void doc.loadingTask.destroy()
        return
      }
      const previous = get().doc
      const key = mapKey(doc.fingerprints[0], file.name)
      set({ doc, file, fileName: file.name, mapKey: key, rememberedScale: recallScale(key), page: null, pageSizeMm: null, analysis: null, ...EMPTY_PAGE_CONTENT })
      void previous?.loadingTask.destroy()
      await get().setPage(1)
      if (get().doc === doc && get().page && opts?.promptScale !== false) set({ scalePromptOpen: true })
    } catch (err) {
      if (token === loadToken) {
        set({ loading: false, loadingStage: null, error: err instanceof Error ? err.message : String(err) })
      }
    }
  },

  setPage: async (pageNumber) => {
    const { doc } = get()
    if (!doc) return
    const token = ++loadToken
    set({ loading: true, loadingStage: 'analysing', error: null })
    try {
      const page = await doc.getPage(pageNumber)
      const [analysis, text] = await Promise.all([analyzePage(page), getPageText(page)])
      if (token !== loadToken) return
      const scaleCandidates = detectScale(text, get().fileName ?? '')
      const viewport = page.getViewport({ scale: 1 })
      set({
        pageNumber,
        page,
        pageSizeMm: [viewport.width * MM_PER_PT, viewport.height * MM_PER_PT],
        analysis,
        scaleCandidates,
        ...EMPTY_PAGE_CONTENT,
        loading: false,
        loadingStage: null,
      })
    } catch (err) {
      if (token === loadToken) {
        set({ loading: false, loadingStage: null, error: err instanceof Error ? err.message : String(err) })
      }
    }
  },

  setOriginalScale: (originalScale) => {
    const { mapKey: key, fileName } = get()
    if (key) rememberScale(key, originalScale, fileName ?? undefined)
    set({ originalScale })
  },
  closeScalePrompt: () => set({ scalePromptOpen: false }),
  setTargetScale: (targetScale) => set({ targetScale }),
  setTool: (tool) => set({ tool }),
  setRendering: (rendering) => set({ rendering }),
  addMeasurement: (coords) =>
    edit((s) => ({ measurements: [...s.measurements, { id: crypto.randomUUID(), coords }] })),
  removeMeasurement: (id) => edit((s) => ({ measurements: s.measurements.filter((m) => m.id !== id) })),
  clearMeasurements: () => edit(() => ({ measurements: [] })),

  placeLegControl: (role, coord) =>
    edit((s) => {
      const key = role === 'start' ? 'startId' : 'endId'
      const existing = s.leg[key]
      if (existing) {
        return { controls: s.controls.map((c) => (c.id === existing ? { ...c, coord } : c)) }
      }
      const control = { id: crypto.randomUUID(), coord }
      return { controls: [...s.controls, control], leg: { ...s.leg, [key]: control.id } }
    }),
  moveControl: (id, coord, opts) =>
    edit((s) => ({ controls: s.controls.map((c) => (c.id === id ? { ...c, coord } : c)) }), opts?.record),
  clearLeg: () =>
    edit(() => ({ controls: [], leg: { startId: null, endId: null }, routes: [], hoveredRouteId: null })),
  addRoute: (waypoints) =>
    edit((s) => {
      const names = new Set(s.routes.map((r) => r.name))
      const letter = [...LETTERS].find((l) => !names.has(`Route ${l}`)) ?? String(s.routes.length + 1)
      const used = new Set(s.routes.map((r) => r.color))
      const color = ROUTE_COLORS.find((c) => !used.has(c)) ?? ROUTE_COLORS[s.routes.length % ROUTE_COLORS.length]
      return { routes: [...s.routes, { id: crypto.randomUUID(), name: `Route ${letter}`, color, waypoints }] }
    }),
  updateRouteWaypoints: (id, waypoints) =>
    edit((s) => ({ routes: s.routes.map((r) => (r.id === id ? { ...r, waypoints } : r)) })),
  renameRoute: (id, name, opts) =>
    edit((s) => ({ routes: s.routes.map((r) => (r.id === id ? { ...r, name } : r)) }), opts?.record),
  removeRoute: (id) =>
    edit((s) => ({
      routes: s.routes.filter((r) => r.id !== id),
      hoveredRouteId: s.hoveredRouteId === id ? null : s.hoveredRouteId,
    })),
  setHoveredRoute: (hoveredRouteId) => set({ hoveredRouteId }),

  checkpoint: () => set((s) => ({ past: pushSnapshot(s.past, snapshotOf(s)), future: [] })),
  undo: () =>
    set((s) => {
      const result = undo(s, snapshotOf(s))
      if (!result) return {}
      const { past, future, state } = result
      return { ...state, past, future, historyVersion: s.historyVersion + 1 }
    }),
  redo: () =>
    set((s) => {
      const result = redo(s, snapshotOf(s))
      if (!result) return {}
      const { past, future, state } = result
      return { ...state, past, future, historyVersion: s.historyVersion + 1 }
    }),
  setLegFocused: (legFocused) => set({ legFocused }),
  }
})

/** Effective working scale (target, or original when no target is set). */
export const selectTargetScale = (s: MapState) => s.targetScale ?? s.originalScale

/** Centre of the leg's start control, or null. */
export const selectLegStart = (s: MapState) => s.controls.find((c) => c.id === s.leg.startId)?.coord ?? null
/** Centre of the leg's end control, or null. */
export const selectLegEnd = (s: MapState) => s.controls.find((c) => c.id === s.leg.endId)?.coord ?? null

export type { MapState }
