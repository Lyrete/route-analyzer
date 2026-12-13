import { compareRoutes, type Coord, type LegComparison, routePath } from '@/geo/leg'
import { lineLength, mmToGround } from '@/geo/scale'
import type { GameLeg } from './legs'

/** Routes within this fraction of the best count as equally good. */
export const TIE_MARGIN = 0.01
/** Drawing is imprecise: a drawn route this close to the best one counts as optimal. */
export const DRAW_LEEWAY = 0.03
/** Up to this much longer than the best is still a good route. */
export const DRAW_GOOD = 0.1

/** Lengths of the leg's routes and the shortest one. */
export function compareLeg(leg: GameLeg, scale: number): LegComparison {
  return compareRoutes(leg.routes, leg.start, leg.end, scale)
}

/** Whether the chosen route is (one of) the best. */
export function isBestChoice(comparison: LegComparison, routeId: string): boolean {
  const route = comparison.routes.find((r) => r.id === routeId)
  return !!route && route.diffRatio <= TIE_MARGIN
}

export type DrawRating = 'optimal' | 'good' | 'long' | 'shorter'

export interface DrawResult {
  /** Ground metres of the drawn route. */
  length: number
  /** Ground metres of the best authored route. */
  best: number
  /** Fraction longer than the best route (negative = shorter). */
  ratio: number
  rating: DrawRating
}

export function rateDrawing(leg: GameLeg, waypoints: readonly Coord[], scale: number): DrawResult {
  const length = mmToGround(lineLength(routePath(leg.start, waypoints, leg.end)), scale)
  const best = Math.min(...compareLeg(leg, scale).routes.map((r) => r.length))
  const ratio = best > 0 ? length / best - 1 : 0
  let rating: DrawRating = 'long'
  if (ratio < -DRAW_LEEWAY) rating = 'shorter'
  else if (ratio <= DRAW_LEEWAY) rating = 'optimal'
  else if (ratio <= DRAW_GOOD) rating = 'good'
  return { length, best, ratio, rating }
}
