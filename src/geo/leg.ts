import { lineLength, mmToGround } from './scale'

export type Coord = number[]

/** Full route polyline: start control, waypoints, end control. */
export function routePath(start: Coord, waypoints: readonly Coord[], end: Coord): Coord[] {
  return [start, ...waypoints, end]
}

/** Point at distance `d` from `a` towards `b`. */
function along(a: Coord, b: Coord, d: number): Coord {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (len === 0) return [a[0], a[1]]
  return [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len]
}

/**
 * Cuts `startR` off the beginning and `endR` off the end of a polyline (measured along it),
 * e.g. so lines stop at control circle edges. Returns [] if nothing is left.
 */
export function trimLine(coords: readonly Coord[], startR: number, endR: number): Coord[] {
  const total = lineLength(coords)
  if (coords.length < 2 || startR + endR >= total) return []
  return sliceLine(coords, startR, total - endR)
}

/** Part of a polyline between distances `from` and `to` measured along it. */
function sliceLine(coords: readonly Coord[], from: number, to: number): Coord[] {
  const out: Coord[] = []
  let walked = 0
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1]
    const b = coords[i]
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1])
    const segStart = walked
    const segEnd = walked + seg
    if (segEnd >= from && segStart <= to) {
      if (out.length === 0) out.push(along(a, b, Math.max(0, from - segStart)))
      if (segEnd <= to) out.push([b[0], b[1]])
      else {
        out.push(along(a, b, to - segStart))
        break
      }
    }
    walked = segEnd
  }
  return out
}

/** Point at distance `d` along a polyline (clamped to its ends). */
export function pointAt(coords: readonly Coord[], d: number): Coord | null {
  if (coords.length === 0) return null
  const at = Math.max(0, Math.min(d, lineLength(coords)))
  return sliceLine(coords, at, at)[0] ?? coords[0]
}

/** Point halfway along a polyline (for labels). */
export function midpoint(coords: readonly Coord[]): Coord | null {
  if (coords.length === 0) return null
  if (coords.length === 1) return coords[0]
  const half = lineLength(coords) / 2
  return sliceLine(coords, half, half)[0] ?? coords[0]
}

export interface RouteInput {
  id: string
  waypoints: readonly Coord[]
}

export interface RouteStats {
  id: string
  /** Ground metres, centre to centre. */
  length: number
  /** Metres longer than the shortest route (0 for the shortest). */
  diff: number
  /** Fraction longer than the shortest route. */
  diffRatio: number
  /** Fraction longer than the straight line between the controls. */
  overStraight: number
}

export interface LegComparison {
  /** Straight-line ground distance between the controls. */
  straight: number
  shortestId: string | null
  routes: RouteStats[]
}

export function compareRoutes(
  routes: readonly RouteInput[],
  start: Coord,
  end: Coord,
  scale: number,
): LegComparison {
  const straight = mmToGround(lineLength([start, end]), scale)
  const lengths = routes.map((r) => mmToGround(lineLength(routePath(start, r.waypoints, end)), scale))
  const min = lengths.length ? Math.min(...lengths) : 0
  const shortestIndex = lengths.indexOf(min)
  return {
    straight,
    shortestId: shortestIndex >= 0 ? routes[shortestIndex].id : null,
    routes: routes.map((r, i) => ({
      id: r.id,
      length: lengths[i],
      diff: lengths[i] - min,
      diffRatio: min > 0 ? lengths[i] / min - 1 : 0,
      overStraight: straight > 0 ? lengths[i] / straight - 1 : 0,
    })),
  }
}

/**
 * OpenLayers view rotation (radians, positive = map turned clockwise) that puts `end`
 * straight above `start` on screen.
 */
export function legUpRotation(start: Coord, end: Coord): number {
  return -Math.atan2(end[0] - start[0], end[1] - start[1])
}

/** Rotates `p` around `origin` by `angle` radians counter-clockwise. */
export function rotatePoint(p: Coord, angle: number, origin: Coord = [0, 0]): Coord {
  const dx = p[0] - origin[0]
  const dy = p[1] - origin[1]
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return [origin[0] + dx * cos - dy * sin, origin[1] + dx * sin + dy * cos]
}

/** Bounding box [minX, minY, maxX, maxY] of `points` after rotating them by `angle` around `origin`. */
export function rotatedBounds(points: readonly Coord[], angle: number, origin: Coord = [0, 0]): number[] {
  const rotated = points.map((p) => rotatePoint(p, angle, origin))
  const xs = rotated.map((p) => p[0])
  const ys = rotated.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
