import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { create } from 'zustand'
import { DEFAULT_SCALE, MM_PER_PT } from '@/geo/scale'
import { analyzePage, type PageAnalysis } from '@/pdf/analyzePage'
import { detectScale, getPageText, type ScaleCandidate } from '@/pdf/detectScale'
import { loadPdf } from '@/pdf/pdfjs'

export type Tool = 'pan' | 'measure' | 'leg'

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
  fileName: string | null
  doc: PDFDocumentProxy | null
  pageNumber: number
  page: PDFPageProxy | null
  /** Page size in millimetres at the original scale: [width, height]. */
  pageSizeMm: [number, number] | null
  analysis: PageAnalysis | null
  /** Scales found on the page or in the file name, best guess first. */
  scaleCandidates: ScaleCandidate[]
  /** Ask the user to confirm the original scale (after opening a file). */
  scalePromptOpen: boolean
  loading: boolean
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

  openFile: (file: File) => Promise<void>
  setPage: (pageNumber: number) => Promise<void>
  setOriginalScale: (scale: number) => void
  closeScalePrompt: () => void
  setTargetScale: (scale: number | null) => void
  setTool: (tool: Tool) => void
  addMeasurement: (coords: number[][]) => void
  removeMeasurement: (id: string) => void
  clearMeasurements: () => void

  /** Places (or replaces) the leg's start or end control. */
  placeLegControl: (role: LegRole, coord: number[]) => void
  moveControl: (id: string, coord: number[]) => void
  clearLeg: () => void
  addRoute: (waypoints: number[][]) => void
  updateRouteWaypoints: (id: string, waypoints: number[][]) => void
  renameRoute: (id: string, name: string) => void
  removeRoute: (id: string) => void
  setHoveredRoute: (id: string | null) => void
}

/** Cleared whenever a different page is shown. */
const EMPTY_PAGE_CONTENT = {
  measurements: [],
  controls: [],
  leg: { startId: null, endId: null },
  routes: [],
  hoveredRouteId: null,
} satisfies Partial<MapState>

// Guards against out-of-order async loads when files/pages change quickly.
let loadToken = 0

export const useMapStore = create<MapState>()((set, get) => ({
  fileName: null,
  doc: null,
  pageNumber: 1,
  page: null,
  pageSizeMm: null,
  analysis: null,
  scaleCandidates: [],
  scalePromptOpen: false,
  loading: false,
  error: null,
  originalScale: DEFAULT_SCALE,
  targetScale: null,
  tool: 'pan',
  ...EMPTY_PAGE_CONTENT,

  openFile: async (file) => {
    const token = ++loadToken
    set({ loading: true, error: null })
    try {
      const doc = await loadPdf(file)
      if (token !== loadToken) {
        void doc.loadingTask.destroy()
        return
      }
      const previous = get().doc
      set({ doc, fileName: file.name, page: null, pageSizeMm: null, analysis: null, ...EMPTY_PAGE_CONTENT })
      void previous?.loadingTask.destroy()
      await get().setPage(1)
      if (get().doc === doc && get().page) set({ scalePromptOpen: true })
    } catch (err) {
      if (token === loadToken) {
        set({ loading: false, error: err instanceof Error ? err.message : String(err) })
      }
    }
  },

  setPage: async (pageNumber) => {
    const { doc } = get()
    if (!doc) return
    const token = ++loadToken
    set({ loading: true, error: null })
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
      })
    } catch (err) {
      if (token === loadToken) {
        set({ loading: false, error: err instanceof Error ? err.message : String(err) })
      }
    }
  },

  setOriginalScale: (originalScale) => set({ originalScale }),
  closeScalePrompt: () => set({ scalePromptOpen: false }),
  setTargetScale: (targetScale) => set({ targetScale }),
  setTool: (tool) => set({ tool }),
  addMeasurement: (coords) =>
    set((s) => ({ measurements: [...s.measurements, { id: crypto.randomUUID(), coords }] })),
  removeMeasurement: (id) => set((s) => ({ measurements: s.measurements.filter((m) => m.id !== id) })),
  clearMeasurements: () => set({ measurements: [] }),

  placeLegControl: (role, coord) =>
    set((s) => {
      const key = role === 'start' ? 'startId' : 'endId'
      const existing = s.leg[key]
      if (existing) {
        return { controls: s.controls.map((c) => (c.id === existing ? { ...c, coord } : c)) }
      }
      const control = { id: crypto.randomUUID(), coord }
      return { controls: [...s.controls, control], leg: { ...s.leg, [key]: control.id } }
    }),
  moveControl: (id, coord) => set((s) => ({ controls: s.controls.map((c) => (c.id === id ? { ...c, coord } : c)) })),
  clearLeg: () => set({ controls: [], leg: { startId: null, endId: null }, routes: [], hoveredRouteId: null }),
  addRoute: (waypoints) =>
    set((s) => {
      const names = new Set(s.routes.map((r) => r.name))
      const letter = [...LETTERS].find((l) => !names.has(`Route ${l}`)) ?? String(s.routes.length + 1)
      const used = new Set(s.routes.map((r) => r.color))
      const color = ROUTE_COLORS.find((c) => !used.has(c)) ?? ROUTE_COLORS[s.routes.length % ROUTE_COLORS.length]
      return { routes: [...s.routes, { id: crypto.randomUUID(), name: `Route ${letter}`, color, waypoints }] }
    }),
  updateRouteWaypoints: (id, waypoints) =>
    set((s) => ({ routes: s.routes.map((r) => (r.id === id ? { ...r, waypoints } : r)) })),
  renameRoute: (id, name) => set((s) => ({ routes: s.routes.map((r) => (r.id === id ? { ...r, name } : r)) })),
  removeRoute: (id) =>
    set((s) => ({
      routes: s.routes.filter((r) => r.id !== id),
      hoveredRouteId: s.hoveredRouteId === id ? null : s.hoveredRouteId,
    })),
  setHoveredRoute: (hoveredRouteId) => set({ hoveredRouteId }),
}))

/** Effective working scale (target, or original when no target is set). */
export const selectTargetScale = (s: MapState) => s.targetScale ?? s.originalScale

/** Centre of the leg's start control, or null. */
export const selectLegStart = (s: MapState) => s.controls.find((c) => c.id === s.leg.startId)?.coord ?? null
/** Centre of the leg's end control, or null. */
export const selectLegEnd = (s: MapState) => s.controls.find((c) => c.id === s.leg.endId)?.coord ?? null

export type { MapState }
