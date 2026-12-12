import type { PDFPageProxy } from 'pdfjs-dist'
import { type CrossingShape, crossingShape, findCrossings, isContourBrown } from '@/geo/contours'
import { pointAt } from '@/geo/leg'
import { renderRegion } from './renderRegion'

/** Rendering sharpness: a 0.14 mm contour line is ~2 px wide. */
const PX_PER_MM = 14
const MARGIN_MM = 1
/** Crossing rules (see `findCrossings`), in page mm. */
const MAX_RUN_MM = 0.8
const MERGE_GAP_MM = 0.1

export interface ContourCrossings {
  /** Counted crossings (contour lines), in page mm. */
  points: number[][]
  /** Brown crossings that don't look like contours (knolls, text, earth banks). */
  ignored: { point: number[]; shape: Exclude<CrossingShape, 'line'> }[]
}

/** Renders the map under a route and finds where it crosses contour lines. */
export async function contourCrossings(
  page: PDFPageProxy,
  pageSizeMm: [number, number],
  path: number[][],
): Promise<ContourCrossings> {
  const xs = path.map((p) => p[0])
  const ys = path.map((p) => p[1])
  const extent: [number, number, number, number] = [
    Math.min(...xs) - MARGIN_MM,
    Math.min(...ys) - MARGIN_MM,
    Math.max(...xs) + MARGIN_MM,
    Math.max(...ys) + MARGIN_MM,
  ]
  const { image, extent: ext, resolution } = await renderRegion(page, pageSizeMm, extent, 1 / PX_PER_MM, 1).promise
  const { width, height } = image
  const data = image.getContext('2d')!.getImageData(0, 0, width, height).data

  const isBrownPx = (px: number, py: number) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return false
    const i = (py * width + px) * 4
    return isContourBrown(data[i], data[i + 1], data[i + 2])
  }
  const toPx = (x: number, y: number): [number, number] => [
    Math.floor((x - ext[0]) / resolution),
    Math.floor((ext[3] - y) / resolution),
  ]
  const isBrownAt = (x: number, y: number) => isBrownPx(...toPx(x, y))

  // Half-pixel steps along the whole route, with each sample's distance along it.
  const step = resolution / 2
  const samples: boolean[] = []
  const dists: number[] = []
  let walked = 0
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n = Math.max(1, Math.ceil(len / step))
    for (let j = i === 1 ? 0 : 1; j <= n; j++) {
      const t = j / n
      samples.push(isBrownAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
      dists.push(walked + len * t)
    }
    walked += len
  }
  // Run centres come back as (fractional) sample indices with a step of 1.
  const distanceAt = (index: number) => {
    const i = Math.floor(index)
    const f = index - i
    return dists[i] + ((dists[i + 1] ?? dists[i]) - dists[i]) * f
  }
  const result: ContourCrossings = { points: [], ignored: [] }
  for (const index of findCrossings(samples, 1, { maxRunMm: MAX_RUN_MM / step, mergeGapMm: MERGE_GAP_MM / step })) {
    const point = pointAt(path, distanceAt(index))
    if (!point) continue
    const shape = crossingShape(isBrownPx, ...toPx(point[0], point[1]), 1 / resolution)
    if (shape === 'line') result.points.push(point)
    else result.ignored.push({ point, shape })
  }
  return result
}
