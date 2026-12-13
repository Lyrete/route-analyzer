/**
 * Polygon scan conversion without anti-aliasing: a cell is inside when its centre is. Terrain
 * classes must stay exact (blended edge colours would read as other classes).
 */

/** A polyline or polygon in cell coordinates: [x0, y0, x1, y1, …]. */
export type Ring = number[]

/** Called for each run of inside cells: row `y`, columns `x0` (inclusive) to `x1` (exclusive). */
export type SpanFn = (y: number, x0: number, x1: number) => void

interface Edge {
  x0: number
  y0: number
  x1: number
  y1: number
  dir: number
}

/** Fills closed rings with the non-zero or even-odd rule, clipped to `width` × `height`. */
export function fillRings(rings: readonly Ring[], evenOdd: boolean, width: number, height: number, span: SpanFn) {
  const edges: Edge[] = []
  let minY = Infinity
  let maxY = -Infinity
  for (const r of rings) {
    const n = r.length / 2
    if (n < 3) continue
    for (let i = 0; i < n; i++) {
      const ax = r[2 * i]
      const ay = r[2 * i + 1]
      const bx = r[2 * ((i + 1) % n)]
      const by = r[2 * ((i + 1) % n) + 1]
      if (ay === by) continue
      edges.push(ay < by ? { x0: ax, y0: ay, x1: bx, y1: by, dir: 1 } : { x0: bx, y0: by, x1: ax, y1: ay, dir: -1 })
      minY = Math.min(minY, ay, by)
      maxY = Math.max(maxY, ay, by)
    }
  }
  if (!edges.length) return
  const yStart = Math.max(0, Math.floor(minY - 0.5) + 1)
  const yEnd = Math.min(height - 1, Math.ceil(maxY - 0.5))
  edges.sort((a, b) => a.y0 - b.y0)
  const crossings: { x: number; dir: number }[] = []
  let next = 0
  let active: Edge[] = []
  for (let y = yStart; y <= yEnd; y++) {
    const cy = y + 0.5
    while (next < edges.length && edges[next].y0 <= cy) active.push(edges[next++])
    active = active.filter((e) => e.y1 > cy)
    crossings.length = 0
    for (const e of active) {
      if (e.y0 > cy) continue
      crossings.push({ x: e.x0 + ((cy - e.y0) * (e.x1 - e.x0)) / (e.y1 - e.y0), dir: e.dir })
    }
    if (crossings.length < 2) continue
    crossings.sort((a, b) => a.x - b.x)
    let winding = 0
    for (let i = 0; i < crossings.length - 1; i++) {
      winding += evenOdd ? 1 : crossings[i].dir
      const inside = evenOdd ? winding % 2 === 1 : winding !== 0
      if (!inside) continue
      // Cells whose centre x + 0.5 lies in [xa, xb).
      const x0 = Math.max(0, Math.ceil(crossings[i].x - 0.5))
      const x1 = Math.min(width, Math.ceil(crossings[i + 1].x - 0.5))
      if (x1 > x0) span(y, x0, x1)
    }
  }
}

/** Points on a circle, as a ring. */
function disc(cx: number, cy: number, r: number, sides = 8): Ring {
  const out: Ring = []
  for (let i = 0; i < sides; i++) {
    const a = (2 * Math.PI * i) / sides
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a))
  }
  return out
}

/**
 * Strokes polylines `width` cells wide with round joins and caps. At least `minWidth` wide,
 * so thin barriers never get holes between cell centres.
 */
export function strokeLines(
  lines: readonly { points: Ring; closed: boolean }[],
  lineWidth: number,
  width: number,
  height: number,
  span: SpanFn,
  minWidth = 1.5,
) {
  const r = Math.max(lineWidth, minWidth) / 2
  for (const { points, closed } of lines) {
    const n = points.length / 2
    if (n === 0) continue
    const segments = closed ? n : n - 1
    for (let i = 0; i < segments; i++) {
      const ax = points[2 * i]
      const ay = points[2 * i + 1]
      const bx = points[2 * ((i + 1) % n)]
      const by = points[2 * ((i + 1) % n) + 1]
      const len = Math.hypot(bx - ax, by - ay)
      if (len === 0) continue
      const nx = (-(by - ay) / len) * r
      const ny = ((bx - ax) / len) * r
      fillRings([[ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny]], false, width, height, span)
    }
    for (let i = 0; i < n; i++) fillRings([disc(points[2 * i], points[2 * i + 1], r)], false, width, height, span)
  }
}
