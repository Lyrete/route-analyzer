/**
 * Approximate climb from contour crossings: a route is sampled along its length on the
 * rendered map, and short runs of contour brown count as one crossing each.
 */

import { colourDistance, labOf } from './colour'
import type { PaletteColor } from './standards'

/**
 * Farthest a pixel may be (CIEDE2000) from the nearest contour colour. Real browns and line
 * edges are within ~7; orange-reds from logos and text start at ~9.
 */
const MAX_CONTOUR_DELTA_E = 8

/**
 * Pixel classifier for a map palette: a pixel is contour colour when the nearest palette
 * colour (in CIELAB) is a contour entry and close enough. Results are cached per colour.
 */
export function contourClassifier(palette: readonly PaletteColor[]): (r: number, g: number, b: number) => boolean {
  const entries = palette.map((p) => ({ lab: labOf(...p.rgb), contour: p.group === 'contour' }))
  const cache = new Map<number, boolean>()
  return (r, g, b) => {
    const key = (r << 16) | (g << 8) | b
    let hit = cache.get(key)
    if (hit === undefined) {
      const lab = labOf(r, g, b)
      let best = entries[0]
      let bestD = Infinity
      for (const e of entries) {
        const d = colourDistance(lab, e.lab)
        if (d < bestD) {
          bestD = d
          best = e
        }
      }
      hit = best.contour && bestD <= MAX_CONTOUR_DELTA_E
      cache.set(key, hit)
    }
    return hit
  }
}

export interface CrossingOptions {
  /** Longer brown runs are not crossings (running along a contour, brown areas). */
  maxRunMm?: number
  /** Runs closer than this are one (anti-aliasing breaks). */
  mergeGapMm?: number
}

/**
 * Crossings in a run of samples taken every `stepMm` along a route.
 * Returns their distances along the route (run centres), in mm.
 */
export function findCrossings(samples: readonly boolean[], stepMm: number, opts: CrossingOptions = {}): number[] {
  const { maxRunMm = 0.8, mergeGapMm = 0.1 } = opts
  const runs: [number, number][] = []
  for (let i = 0; i < samples.length; i++) {
    if (!samples[i]) continue
    const last = runs[runs.length - 1]
    if (last && (i - last[1] - 1) * stepMm < mergeGapMm) last[1] = i
    else runs.push([i, i])
  }
  return runs
    .filter(([a, b]) => (b - a + 1) * stepMm <= maxRunMm)
    .map(([a, b]) => ((a + b) / 2) * stepMm)
}

export interface ClimbEstimate {
  /** Up and down together, in metres. */
  total: number
  /** Only when the leg's height difference is known. */
  climb?: number
  descent?: number
  /** The height difference is more than the crossings allow (missed or extra contours). */
  inconsistent?: boolean
}

/**
 * With `dh` (finish minus start height) known: climb − descent = dh and
 * climb + descent = total, so climb = (total + dh) / 2.
 */
export function climbEstimate(crossings: number, interval: number, dh?: number | null): ClimbEstimate {
  const total = crossings * interval
  if (dh == null || !Number.isFinite(dh)) return { total }
  return {
    total,
    climb: Math.max(0, (total + dh) / 2),
    descent: Math.max(0, (total - dh) / 2),
    inconsistent: Math.abs(dh) > total + 1e-9,
  }
}

/** "Equidistance 2.5 m", "contour interval 2,5 m", "käyräväli 2,5 m", "Ekvidistans 5 m". */
const INTERVAL_PATTERN =
  /(?:equidistance|contour\s+interval|k[äa]yr[äa]v[äa]li|ekvidistans|[äa]quidistanz)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*m(?![a-z])/i

/** Contour interval written on the map, in metres, or null. */
export function detectContourInterval(pageText: string): number | null {
  const m = INTERVAL_PATTERN.exec(pageText)
  if (!m) return null
  const value = Number(m[1].replace(',', '.'))
  return value > 0 && value <= 25 ? value : null
}

/**
 * What the brown shape at a crossing looks like: `line` (a contour), `blob` (compact: knoll,
 * small depression, text) or `tagged` (a line with spikes on its side: earth bank).
 */
export type CrossingShape = 'line' | 'blob' | 'tagged'

export interface ShapeOptions {
  /** Window around the crossing; a contour always leaves it, compact symbols don't. */
  radiusMm?: number
  /** How far a tag sticks out beyond the line's usual width. */
  tagMm?: number
}

/**
 * Classifies the brown shape connected to pixel (`cx`, `cy`). `isBrown` reads the rendered
 * map in pixels; `pxPerMm` is its sharpness.
 */
export function crossingShape(
  isBrown: (x: number, y: number) => boolean,
  cx: number,
  cy: number,
  pxPerMm: number,
  opts: ShapeOptions = {},
): CrossingShape {
  const { radiusMm = 1.5, tagMm = 0.3 } = opts
  const r = radiusMm * pxPerMm
  const half = Math.ceil(r) + 1
  const size = 2 * half + 1
  const inside = (x: number, y: number) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r

  // Nearest brown pixel (the crossing is a run centre, so it is at most a few pixels off).
  let seed: [number, number] | null = null
  for (let d = 0; d <= 3 && !seed; d++) {
    for (let dy = -d; dy <= d && !seed; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === d && isBrown(cx + dx, cy + dy)) {
          seed = [cx + dx, cy + dy]
          break
        }
      }
    }
  }
  // Nothing to judge: keep the crossing.
  if (!seed) return 'line'

  // Flood fill (8-connected: thin anti-aliased diagonals) within the window.
  const seen = new Uint8Array(size * size)
  const index = (x: number, y: number) => (y - cy + half) * size + (x - cx + half)
  const pixels: [number, number][] = []
  const stack: [number, number][] = [seed]
  seen[index(...seed)] = 1
  let reachesEdge = false
  while (stack.length) {
    const [x, y] = stack.pop()!
    pixels.push([x, y])
    if (Math.hypot(x - cx, y - cy) >= r - 1.5) reachesEdge = true
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (!inside(nx, ny)) continue
        const i = index(nx, ny)
        if (seen[i] || !isBrown(nx, ny)) continue
        seen[i] = 1
        stack.push([nx, ny])
      }
    }
  }
  if (!reachesEdge) return 'blob'

  // Width profile along the shape's main direction: tags show up as repeated spikes.
  let mx = 0
  let my = 0
  for (const [x, y] of pixels) {
    mx += x
    my += y
  }
  mx /= pixels.length
  my /= pixels.length
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (const [x, y] of pixels) {
    sxx += (x - mx) ** 2
    syy += (y - my) ** 2
    sxy += (x - mx) * (y - my)
  }
  const angle = Math.atan2(2 * sxy, sxx - syy) / 2
  const [ux, uy] = [Math.cos(angle), Math.sin(angle)]
  const widths = new Map<number, number>()
  for (const [x, y] of pixels) {
    const t = Math.round((x - mx) * ux + (y - my) * uy)
    widths.set(t, (widths.get(t) ?? 0) + 1)
  }
  const ts = [...widths.keys()].sort((a, b) => a - b)
  const sorted = ts.map((t) => widths.get(t)!).sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  const spike = median + tagMm * pxPerMm
  let clusters = 0
  let inSpike = false
  for (const t of ts) {
    const isSpike = widths.get(t)! >= spike
    if (isSpike && !inSpike) clusters++
    inSpike = isSpike
  }
  return clusters >= 2 ? 'tagged' : 'line'
}
