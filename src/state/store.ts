import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { useMemo } from 'react'
import { create } from 'zustand'
import { detectContourInterval } from '@/geo/contours'
import { courseLegs } from '@/geo/course'
import {
  type ColourShares,
  guessStandard,
  MAP_STANDARDS,
  type MapStandardId,
  type StandardSource,
} from '@/geo/standards'
import { DEFAULT_SCALE, MM_PER_PT } from '@/geo/scale'
import { ROUTE_COLORS } from '@/geo/symbols'
import { analyzePage, type PageAnalysis } from '@/pdf/analyzePage'
import { pageColourShares } from '@/pdf/detectStandard'
import { detectScale, getPageText, type ScaleCandidate } from '@/pdf/detectScale'
import { loadPdf } from '@/pdf/pdfjs'
import { errorMessage } from '@/lib/utils'
import { pushSnapshot, redo, undo } from './history'
import { mapKey, type PageMemory, recallPage, recallScale, rememberPage, rememberScale } from './mapMemory'

export type Tool = 'pan' | 'measure' | 'course' | 'leg'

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

/** A standalone leg for trying things out, separate from the course. */
export interface FreeLeg {
  start: Control | null
  end: Control | null
}

/** The leg shown in the leg tool: the free leg, or two consecutive course controls. */
export type LegSelection = { kind: 'free' } | { kind: 'course'; startId: string; endId: string }

export interface Route {
  id: string
  name: string
  color: string
  /** Controls of the leg the route belongs to (course or free leg controls). */
  fromId: string
  toId: string
  /** Points between the start and end control, in page millimetres. */
  waypoints: number[][]
}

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
  /** Mapping standard the map follows: symbol sizes, colours, default contour interval. */
  mapStandard: MapStandardId
  /** Where `mapStandard` came from; guesses from the scale follow scale changes. */
  mapStandardSource: StandardSource
  /** Why the standard was recognised from the map colours, for the UI. */
  mapStandardEvidence: string | null
  /** Contour interval in metres (from the map text, or the standard's default). */
  contourInterval: number

  tool: Tool
  /** A shared course is shown: nothing can be edited (measuring still works). */
  viewOnly: boolean
  measurements: Measurement[]

  /** The course in order: start, numbered controls, finish (the last one). */
  controls: Control[]
  freeLeg: FreeLeg
  selectedLeg: LegSelection
  /** Routes of every leg; each names its leg's controls. */
  routes: Route[]
  /** Height difference (finish minus start, m) of legs, by `legKey`, where the user gave one. */
  legHeights: Record<string, number>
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
  setMapStandard: (id: MapStandardId) => void
  setContourInterval: (interval: number) => void
  /** Height difference of the selected leg; null = unknown. */
  setLegHeight: (dh: number | null, opts?: EditOptions) => void
  setTool: (tool: Tool) => void
  setRendering: (rendering: boolean) => void
  addMeasurement: (coords: number[][]) => void
  removeMeasurement: (id: string) => void
  clearMeasurements: () => void

  /** Adds a control to the end of the course. */
  appendControl: (coord: number[]) => void
  /** Removes a course control and the routes of its legs. */
  removeControl: (id: string) => void
  clearCourse: () => void
  selectLeg: (selection: LegSelection) => void
  /** Places (or replaces) the free leg's start or end control. */
  placeLegControl: (role: LegRole, coord: number[]) => void
  /** `record: false` for continuous changes after a `checkpoint()` (e.g. while dragging). */
  moveControl: (id: string, coord: number[], opts?: EditOptions) => void
  /** Removes the selected leg's routes (and the free leg's controls). */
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
  freeLeg: FreeLeg
  selectedLeg: LegSelection
  routes: Route[]
  legHeights: Record<string, number>
  measurements: Measurement[]
}

const snapshotOf = (s: MapState): EditSnapshot => ({
  controls: s.controls,
  freeLeg: s.freeLeg,
  selectedLeg: s.selectedLeg,
  routes: s.routes,
  legHeights: s.legHeights,
  measurements: s.measurements,
})

export const FREE_LEG: LegSelection = { kind: 'free' }

/** Selection of the course leg between these controls. */
export const courseLeg = (ids: { startId: string; endId: string }): LegSelection => ({ kind: 'course', ...ids })

/** The course's first leg, or the free leg when there is no course. */
export function firstLegSelection(controls: readonly { id: string }[]): LegSelection {
  const [first] = courseLegs(controls)
  return first ? courseLeg(first) : FREE_LEG
}

/** Cleared whenever a different page is shown. */
const EMPTY_PAGE_CONTENT = {
  measurements: [],
  controls: [],
  freeLeg: { start: null, end: null } as FreeLeg,
  selectedLeg: FREE_LEG,
  routes: [],
  legHeights: {},
  hoveredRouteId: null,
  past: [],
  future: [],
  legFocused: false,
} satisfies Partial<MapState>

/** Standard and contour interval for a page that wasn't seen before. */
function recognisePage(text: string, originalScale: number, shares: ColourShares | null): PageMemory {
  const { id, source, evidence } = guessStandard(text, originalScale, shares)
  return {
    standard: id,
    source,
    evidence,
    contourInterval: detectContourInterval(text) ?? MAP_STANDARDS[id].defaultInterval,
  }
}

const fromMemory = (m: PageMemory) => ({
  mapStandard: m.standard,
  mapStandardSource: m.source,
  mapStandardEvidence: m.evidence ?? null,
  contourInterval: m.contourInterval,
})

/** Saves the current page's standard and interval with the map (see `mapMemory`). */
function rememberCurrentPage(s: MapState) {
  if (!s.mapKey || !s.page) return
  rememberPage(
    s.mapKey,
    s.pageNumber,
    {
      standard: s.mapStandard,
      source: s.mapStandardSource,
      evidence: s.mapStandardEvidence ?? undefined,
      contourInterval: s.contourInterval,
    },
    s.fileName ?? undefined,
  )
}

/** Changes the standard; an interval still at the old standard's default follows to the new one. */
function switchStandard(s: MapState, id: MapStandardId): Partial<MapState> {
  const keepInterval = s.contourInterval !== MAP_STANDARDS[s.mapStandard].defaultInterval
  return { mapStandard: id, contourInterval: keepInterval ? s.contourInterval : MAP_STANDARDS[id].defaultInterval }
}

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
  mapStandard: 'issprom-2019',
  mapStandardSource: 'scale',
  mapStandardEvidence: null,
  contourInterval: MAP_STANDARDS['issprom-2019'].defaultInterval,
  tool: 'pan',
  viewOnly: false,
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
      set({ doc, file, fileName: file.name, viewOnly: false, mapKey: key, rememberedScale: recallScale(key), page: null, pageSizeMm: null, analysis: null, ...EMPTY_PAGE_CONTENT })
      void previous?.loadingTask.destroy()
      await get().setPage(1)
      if (get().doc === doc && get().page && opts?.promptScale !== false) set({ scalePromptOpen: true })
    } catch (err) {
      if (token === loadToken) {
        set({ loading: false, loadingStage: null, error: errorMessage(err) })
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
      const viewport = page.getViewport({ scale: 1 })
      const pageSizeMm: [number, number] = [viewport.width * MM_PER_PT, viewport.height * MM_PER_PT]
      // A page seen before keeps what was recognised or chosen then: no colour analysis.
      const key = get().mapKey
      const remembered = key ? recallPage(key, pageNumber) : null
      const [analysis, text, shares] = await Promise.all([
        analyzePage(page),
        getPageText(page),
        remembered
          ? null
          : pageColourShares(page, pageSizeMm).catch((e: unknown) => {
              console.warn('Colour analysis failed', e)
              return null
            }),
      ])
      if (token !== loadToken) return
      const scaleCandidates = detectScale(text, get().fileName ?? '')
      const memory = remembered ?? recognisePage(text, get().originalScale, shares)
      set({
        pageNumber,
        page,
        pageSizeMm,
        analysis,
        scaleCandidates,
        ...fromMemory(memory),
        ...EMPTY_PAGE_CONTENT,
        loading: false,
        loadingStage: null,
      })
      if (!remembered) rememberCurrentPage(get())
    } catch (err) {
      if (token === loadToken) {
        set({ loading: false, loadingStage: null, error: errorMessage(err) })
      }
    }
  },

  setOriginalScale: (originalScale) => {
    const { mapKey: key, fileName } = get()
    if (key) rememberScale(key, originalScale, fileName ?? undefined)
    set((s) => {
      // A standard guessed from the scale follows the scale.
      if (s.mapStandardSource !== 'scale') return { originalScale }
      const { id } = guessStandard('', originalScale)
      return { originalScale, ...switchStandard(s, id) }
    })
    rememberCurrentPage(get())
  },
  closeScalePrompt: () => set({ scalePromptOpen: false }),
  setTargetScale: (targetScale) => set({ targetScale }),
  setMapStandard: (id) => {
    set((s) => ({ ...switchStandard(s, id), mapStandardSource: 'user', mapStandardEvidence: null }))
    rememberCurrentPage(get())
  },
  setContourInterval: (contourInterval) => {
    set({ contourInterval })
    rememberCurrentPage(get())
  },
  setLegHeight: (dh, opts) =>
    edit((s) => {
      const ids = selectLegIds(s)
      if (!ids) return {}
      const { [legKey(ids)]: _old, ...rest } = s.legHeights
      return { legHeights: dh == null ? rest : { ...rest, [legKey(ids)]: dh } }
    }, opts?.record),
  // The viewer has no course or leg editing.
  setTool: (tool) => set((s) => (s.viewOnly && (tool === 'course' || tool === 'leg') ? {} : { tool })),
  setRendering: (rendering) => set({ rendering }),
  addMeasurement: (coords) =>
    edit((s) => ({ measurements: [...s.measurements, { id: crypto.randomUUID(), coords }] })),
  removeMeasurement: (id) => edit((s) => ({ measurements: s.measurements.filter((m) => m.id !== id) })),
  clearMeasurements: () => edit(() => ({ measurements: [] })),

  appendControl: (coord) =>
    edit((s) => {
      const controls = [...s.controls, { id: crypto.randomUUID(), coord }]
      // Building a course while the free leg is unused: show its first leg in the leg tool.
      const selectFirst = s.selectedLeg.kind === 'free' && !s.freeLeg.start && controls.length === 2
      return {
        controls,
        selectedLeg: selectFirst ? firstLegSelection(controls) : s.selectedLeg,
      }
    }),
  removeControl: (id) =>
    edit((s) => {
      const controls = s.controls.filter((c) => c.id !== id)
      const sel = s.selectedLeg
      let selectedLeg = sel
      if (sel.kind === 'course' && (sel.startId === id || sel.endId === id)) {
        selectedLeg = firstLegSelection(controls)
      }
      return {
        controls,
        selectedLeg,
        routes: s.routes.filter((r) => r.fromId !== id && r.toId !== id),
        hoveredRouteId: null,
      }
    }),
  clearCourse: () =>
    edit((s) => {
      const ids = new Set(s.controls.map((c) => c.id))
      return {
        controls: [],
        selectedLeg: FREE_LEG,
        routes: s.routes.filter((r) => !ids.has(r.fromId) && !ids.has(r.toId)),
        hoveredRouteId: null,
      }
    }),
  // Not an undo step of its own (undo restores the selection along with the content).
  selectLeg: (selectedLeg) => set({ selectedLeg, hoveredRouteId: null }),
  placeLegControl: (role, coord) =>
    edit((s) => {
      const existing = s.freeLeg[role]
      const control = existing ? { ...existing, coord } : { id: crypto.randomUUID(), coord }
      return { freeLeg: { ...s.freeLeg, [role]: control } }
    }),
  moveControl: (id, coord, opts) =>
    edit((s) => {
      const move = (c: Control | null) => (c?.id === id ? { ...c, coord } : c)
      const freeLeg = s.freeLeg.start?.id === id || s.freeLeg.end?.id === id
        ? { start: move(s.freeLeg.start), end: move(s.freeLeg.end) }
        : s.freeLeg
      return { controls: s.controls.map((c) => (c.id === id ? { ...c, coord } : c)), freeLeg }
    }, opts?.record),
  clearLeg: () =>
    edit((s) => {
      const ids = selectLegIds(s)
      const routes = ids ? s.routes.filter((r) => !isLegRoute(r, ids)) : s.routes
      const free = s.selectedLeg.kind === 'free'
      return { routes, hoveredRouteId: null, ...(free ? { freeLeg: { start: null, end: null } } : {}) }
    }),
  addRoute: (waypoints) =>
    edit((s) => {
      const ids = selectLegIds(s)
      if (!ids) return {}
      const legRoutes = s.routes.filter((r) => isLegRoute(r, ids))
      const names = new Set(legRoutes.map((r) => r.name))
      const letter = [...LETTERS].find((l) => !names.has(`Route ${l}`)) ?? String(legRoutes.length + 1)
      const used = new Set(legRoutes.map((r) => r.color))
      const color = ROUTE_COLORS.find((c) => !used.has(c)) ?? ROUTE_COLORS[legRoutes.length % ROUTE_COLORS.length]
      const route = { id: crypto.randomUUID(), name: `Route ${letter}`, color, fromId: ids.startId, toId: ids.endId, waypoints }
      return { routes: [...s.routes, route] }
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

/** The map's standard. */
export const selectStandard = (s: Pick<MapState, 'mapStandard'>) => MAP_STANDARDS[s.mapStandard]

/** Effective working scale (target, or original when no target is set). */
export const selectTargetScale = (s: MapState) => s.targetScale ?? s.originalScale

type LegContent = Pick<MapState, 'controls' | 'freeLeg' | 'selectedLeg'>

/** Control ids of the selected leg, once it has both controls. */
export function selectLegIds(s: LegContent): { startId: string; endId: string } | null {
  const sel = s.selectedLeg
  if (sel.kind === 'course') return { startId: sel.startId, endId: sel.endId }
  const { start, end } = s.freeLeg
  return start && end ? { startId: start.id, endId: end.id } : null
}

const legControl = (s: LegContent, role: LegRole) => {
  const sel = s.selectedLeg
  if (sel.kind === 'free') return s.freeLeg[role]
  const id = role === 'start' ? sel.startId : sel.endId
  return s.controls.find((c) => c.id === id) ?? null
}

/** Centre of the selected leg's start control, or null. */
export const selectLegStart = (s: LegContent) => legControl(s, 'start')?.coord ?? null
/** Centre of the selected leg's end control, or null. */
export const selectLegEnd = (s: LegContent) => legControl(s, 'end')?.coord ?? null

export const legKey = (ids: { startId: string; endId: string }) => `${ids.startId}:${ids.endId}`

/** Height difference of the selected leg, or null when unknown. */
export function selectLegHeight(s: LegContent & Pick<MapState, 'legHeights'>): number | null {
  const ids = selectLegIds(s)
  return ids ? (s.legHeights[legKey(ids)] ?? null) : null
}

export const isLegRoute = (r: Route, ids: { startId: string; endId: string }) =>
  r.fromId === ids.startId && r.toId === ids.endId

/** Routes of the selected leg. Returns a new array: use with `useMemo`, not as a store selector. */
export function legRoutes(s: LegContent & Pick<MapState, 'routes'>): Route[] {
  const ids = selectLegIds(s)
  return ids ? s.routes.filter((r) => isLegRoute(r, ids)) : []
}

/** Routes of the selected leg, kept while they don't change. */
export function useSelectedLegRoutes(): Route[] {
  const controls = useMapStore((s) => s.controls)
  const freeLeg = useMapStore((s) => s.freeLeg)
  const selectedLeg = useMapStore((s) => s.selectedLeg)
  const routes = useMapStore((s) => s.routes)
  return useMemo(() => legRoutes({ controls, freeLeg, selectedLeg, routes }), [controls, freeLeg, selectedLeg, routes])
}

export type { MapState }
