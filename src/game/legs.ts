import { type ControlKind, controlKind, controlLabel } from '@/geo/course'
import type { Coord } from '@/geo/leg'
import type { MapStandardId } from '@/geo/standards'

/** A map the game is played on: one page of a PDF in `public/game-maps/` (not committed). */
export interface GameMap {
  /** File name under `/game-maps/`. */
  file: string
  page: number
  scale: number
  standard: MapStandardId
}

export interface GameCourse {
  id: string
  name: string
  map: GameMap
  /** Start, numbered controls, finish; circle centres in page millimetres (y up). */
  controls: Coord[]
}

/** Route choices of a course by leg label ('11–12'): waypoints between the controls. */
export type CourseRoutes = Record<string, Coord[][]>

/** A map's routes file: route choices by course id. */
export type RoutesFile = Record<string, CourseRoutes>

export interface Leg {
  /** 'S–1', '1–2', …, '17–F'. */
  label: string
  start: Coord
  end: Coord
  startKind: ControlKind
  endKind: ControlKind
}

export interface GameRoute {
  id: string
  waypoints: Coord[]
}

export interface GameLeg extends Leg {
  routes: GameRoute[]
}

/** Every leg of a course, in order. */
export function courseLegs(course: GameCourse): Leg[] {
  const { controls } = course
  const n = controls.length
  return controls.slice(1).map((end, i) => ({
    label: `${controlLabel(i, n)}–${controlLabel(i + 1, n)}`,
    start: controls[i],
    end,
    startKind: controlKind(i, n),
    endKind: controlKind(i + 1, n),
  }))
}

/** Legs that can be played: those with at least two route choices. */
export function playableLegs(course: GameCourse, routes: CourseRoutes): GameLeg[] {
  return courseLegs(course).flatMap((leg) => {
    const choices = routes[leg.label] ?? []
    if (choices.length < 2) return []
    return [{ ...leg, routes: choices.map((waypoints, r) => ({ id: `${leg.label}:${r}`, waypoints })) }]
  })
}
