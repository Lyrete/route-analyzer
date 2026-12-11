import type { Coord } from './leg'

/** A label to place next to `path`, `width` × `height` in the same units as the coordinates. */
export interface LabelRequest {
  id: string
  path: readonly Coord[]
  width: number
  height: number
}

export interface Obstacles {
  /** Polylines labels must not touch (the labelled paths are always included). */
  lines?: readonly (readonly Coord[])[]
  circles?: readonly { center: Coord; radius: number }[]
}

export interface PlaceOptions {
  /** Distance between a label and its own line. */
  gap?: number
  /** Clearance kept around every label. */
  padding?: number
}

type Box = [number, number, number, number]

/** Positions along the line, from the middle outwards. */
const FRACTIONS = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8, 0.15, 0.85, 0.1, 0.9]

/**
 * Places each label beside its path (offset from the line, either side), so that no label
 * touches any line, circle or other label. Labels are placed in order; a label without a
 * free spot is left out of the result. Works in any 2D frame where the labels are
 * axis-aligned boxes (e.g. screen pixels).
 */
export function placeLabels(
  requests: readonly LabelRequest[],
  obstacles: Obstacles = {},
  { gap = 4, padding = 2 }: PlaceOptions = {},
): Map<string, Coord> {
  const lines = [...requests.map((r) => r.path), ...(obstacles.lines ?? [])]
  const circles = obstacles.circles ?? []
  const placed: Box[] = []
  const result = new Map<string, Coord>()

  const free = (box: Box) =>
    !placed.some((p) => boxesOverlap(p, box)) &&
    !circles.some((c) => circleTouchesBox(c.center, c.radius, box)) &&
    !lines.some((line) => polylineTouchesBox(line, box))

  for (const req of requests) {
    const total = pathLength(req.path)
    if (total <= 0) continue
    const halfW = req.width / 2 + padding
    const halfH = req.height / 2 + padding
    search: for (const t of FRACTIONS) {
      const { point, dir } = pointAlong(req.path, total * t)
      const normal = [-dir[1], dir[0]]
      // Distance from the box centre to its edge in the normal direction.
      const support = Math.abs(normal[0]) * (req.width / 2) + Math.abs(normal[1]) * (req.height / 2)
      for (const side of [1, -1]) {
        const d = side * (gap + support)
        const center = [point[0] + normal[0] * d, point[1] + normal[1] * d]
        const box: Box = [center[0] - halfW, center[1] - halfH, center[0] + halfW, center[1] + halfH]
        if (free(box)) {
          placed.push(box)
          result.set(req.id, center)
          break search
        }
      }
    }
  }
  return result
}

function pathLength(path: readonly Coord[]): number {
  let total = 0
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1])
  return total
}

/** Point at `distance` along the path and the unit direction of its segment there. */
function pointAlong(path: readonly Coord[], distance: number): { point: Coord; dir: Coord } {
  let left = distance
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len === 0) continue
    const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
    if (left <= len || i === path.length - 1) {
      const f = Math.min(left, len)
      return { point: [a[0] + dir[0] * f, a[1] + dir[1] * f], dir }
    }
    left -= len
  }
  return { point: path[0], dir: [1, 0] }
}

function boxesOverlap(a: Box, b: Box): boolean {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
}

function circleTouchesBox(c: Coord, r: number, box: Box): boolean {
  const dx = Math.max(box[0] - c[0], 0, c[0] - box[2])
  const dy = Math.max(box[1] - c[1], 0, c[1] - box[3])
  return dx * dx + dy * dy < r * r
}

function polylineTouchesBox(line: readonly Coord[], box: Box): boolean {
  for (let i = 1; i < line.length; i++) if (segmentTouchesBox(line[i - 1], line[i], box)) return true
  return false
}

/** Liang–Barsky clipping: does segment a–b pass through the box? */
function segmentTouchesBox(a: Coord, b: Coord, [minX, minY, maxX, maxY]: Box): boolean {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  let t0 = 0
  let t1 = 1
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0
    const r = q / p
    if (p < 0) {
      if (r > t1) return false
      if (r > t0) t0 = r
    } else {
      if (r < t0) return false
      if (r < t1) t1 = r
    }
    return true
  }
  return (
    clip(-dx, a[0] - minX) && clip(dx, maxX - a[0]) && clip(-dy, a[1] - minY) && clip(dy, maxY - a[1]) && t0 <= t1
  )
}
