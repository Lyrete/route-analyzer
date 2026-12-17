import { create } from 'zustand'
import type { Coord } from '@/geo/leg'
import { ROUTE_COLORS } from '@/geo/symbols'
import { errorMessage } from '@/lib/utils'
import { COURSES } from './courses'
import { type CourseRoutes, type GameCourse, type GameLeg, playableLegs, type RoutesFile } from './legs'
import { type GameMapPage, loadMapPage } from './mapPage'
import { loadRoutes } from './routes'
import { compareLeg, type DrawResult, isBestChoice, rateDrawing } from './score'

export type GameMode = 'choose' | 'draw'

export interface LegResult {
  label: string
  /** Choose mode: picked a best route. */
  correct?: boolean
  /** Draw mode. */
  draw?: DrawResult
}

interface GameState {
  mode: GameMode
  course: GameCourse | null
  legs: GameLeg[]
  legIndex: number
  /** Route ids of the current leg in the order shown (labelled A, B, C…). */
  order: string[]
  /** Choose mode: the picked route. */
  chosenId: string | null
  /** Draw mode: the finished drawing's points between the controls. */
  drawing: Coord[] | null
  /** Draw mode: a route is being drawn on the map. */
  drawingInProgress: boolean
  /** The answer was submitted: show the routes and the result. */
  revealed: boolean
  results: LegResult[]
  hoveredRouteId: string | null

  /** Route choices of each map file, once loaded. */
  routes: Record<string, RoutesFile> | null
  map: GameMapPage | null
  mapLoading: boolean
  mapError: string | null

  loadAllRoutes: () => Promise<void>
  start: (course: GameCourse, mode: GameMode) => void
  quit: () => void
  choose: (routeId: string) => void
  /** Draw mode: a finished drawing, or null to draw again. */
  setDrawing: (waypoints: Coord[] | null) => void
  setDrawingInProgress: (drawing: boolean) => void
  submit: () => void
  next: () => void
  setHoveredRoute: (id: string | null) => void
}

function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const legState = (leg: GameLeg | undefined) => ({
  order: leg ? shuffled(leg.routes.map((r) => r.id)) : [],
  chosenId: null,
  drawing: null,
  drawingInProgress: false,
  revealed: false,
  hoveredRouteId: null,
})

let loadToken = 0

export const useGameStore = create<GameState>()((set, get) => ({
  mode: 'choose',
  course: null,
  legs: [],
  legIndex: 0,
  ...legState(undefined),
  results: [],
  routes: null,
  map: null,
  mapLoading: false,
  mapError: null,

  loadAllRoutes: async () => {
    const files = [...new Set(COURSES.map((c) => c.map.file))]
    const loaded = await Promise.all(files.map((f) => loadRoutes(f).catch(() => ({}))))
    set({ routes: Object.fromEntries(files.map((f, i) => [f, loaded[i]])) })
  },
  start: (course, mode) => {
    const legs = shuffled(playableLegs(course, courseRoutes(get(), course)))
    const sameMap = get().course?.map.file === course.map.file && get().course?.map.page === course.map.page
    set({ course, mode, legs, legIndex: 0, results: [], ...legState(legs[0]) })
    if (sameMap && get().map) return
    const token = ++loadToken
    set({ map: null, mapLoading: true, mapError: null })
    loadMapPage(course.map).then(
      (map) => token === loadToken && set({ map, mapLoading: false }),
      (err: unknown) =>
        token === loadToken && set({ mapLoading: false, mapError: errorMessage(err) }),
    )
  },
  quit: () => set({ course: null, legs: [], results: [], ...legState(undefined) }),

  choose: (routeId) => {
    if (!get().revealed) set({ chosenId: routeId })
  },
  setDrawing: (drawing) => {
    if (!get().revealed) set({ drawing })
  },
  setDrawingInProgress: (drawingInProgress) => set({ drawingInProgress }),

  submit: () => {
    const s = get()
    const leg = s.legs[s.legIndex]
    if (!leg || !s.course || s.revealed) return
    const scale = s.course.map.scale
    let result: LegResult
    if (s.mode === 'choose') {
      if (!s.chosenId) return
      result = { label: leg.label, correct: isBestChoice(compareLeg(leg, scale), s.chosenId) }
    } else {
      if (!s.drawing) return
      result = { label: leg.label, draw: rateDrawing(leg, s.drawing, scale) }
    }
    set({ revealed: true, results: [...s.results, result] })
  },
  next: () => {
    const s = get()
    const legIndex = s.legIndex + 1
    set({ legIndex, ...legState(s.legs[legIndex]) })
  },
  setHoveredRoute: (hoveredRouteId) => set({ hoveredRouteId }),
}))

/** Loaded route choices of a course. */
export const courseRoutes = (s: Pick<GameState, 'routes'>, course: GameCourse): CourseRoutes =>
  s.routes?.[course.map.file]?.[course.id] ?? {}

/** The leg being played; null once every leg is done. */
export const selectLeg = (s: GameState): GameLeg | null => s.legs[s.legIndex] ?? null

/** Display letter and colour of a route of the current leg. */
export function routeAppearance(order: readonly string[], id: string): { letter: string; color: string } {
  const i = order.indexOf(id)
  return { letter: String.fromCharCode(65 + i), color: ROUTE_COLORS[i % ROUTE_COLORS.length] }
}
