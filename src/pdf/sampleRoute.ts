import type { PDFPageProxy } from 'pdfjs-dist'
import { contourClassifier, type CrossingShape, crossingShape, findCrossings } from '@/geo/contours'
import { type MapStandard, symbolEnlargement } from '@/geo/standards'
import { pointAt } from '@/geo/leg'
import { renderRegion } from './renderRegion'

/** The rules below are for a contour this wide (mm on the page); they scale with the real width. */
const REFERENCE_CONTOUR_MM = 0.14
/** Rendering sharpness for the reference contour: ~2 px wide. */
const PX_PER_MM = 14
const MARGIN_MM = 1
/** Crossing rules (see `findCrossings`) for the reference contour, page mm. */
const MAX_RUN_MM = 0.8
const MERGE_GAP_MM = 0.1

/** One classifier per standard (it caches colours). */
const classifiers = new WeakMap<MapStandard, ReturnType<typeof contourClassifier>>()
function classifierFor(standard: MapStandard) {
  let c = classifiers.get(standard)
  if (!c) classifiers.set(standard, (c = contourClassifier(standard.palette)))
  return c
}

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
  standard: MapStandard,
  originalScale: number,
): Promise<ContourCrossings> {
  // Symbols on the page are enlarged with the map; contours are `f` times the reference width.
  const enlarge = symbolEnlargement(standard, originalScale)
  const f = (standard.contour.width * enlarge) / REFERENCE_CONTOUR_MM
  const shape = {
    // Wide enough to see a whole knoll and several earth bank tags.
    radiusMm: 2.5 * Math.max(standard.knollDiameter, standard.earthBankTagSpacing) * enlarge,
    // Tags stick out well beyond the line itself.
    tagMm: 2 * standard.contour.width * enlarge,
  }
  const isContour = classifierFor(standard)
  const xs = path.map((p) => p[0])
  const ys = path.map((p) => p[1])
  const extent: [number, number, number, number] = [
    Math.min(...xs) - MARGIN_MM,
    Math.min(...ys) - MARGIN_MM,
    Math.max(...xs) + MARGIN_MM,
    Math.max(...ys) + MARGIN_MM,
  ]
  const { image, extent: ext, resolution } = await renderRegion(page, pageSizeMm, extent, f / PX_PER_MM, 1).promise
  const { width, height } = image
  const data = image.getContext('2d')!.getImageData(0, 0, width, height).data

  const isBrownPx = (px: number, py: number) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return false
    const i = (py * width + px) * 4
    return isContour(data[i], data[i + 1], data[i + 2])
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
  for (const index of findCrossings(samples, 1, { maxRunMm: (MAX_RUN_MM * f) / step, mergeGapMm: (MERGE_GAP_MM * f) / step })) {
    const point = pointAt(path, distanceAt(index))
    if (!point) continue
    const kind = crossingShape(isBrownPx, ...toPx(point[0], point[1]), 1 / resolution, shape)
    if (kind === 'line') result.points.push(point)
    else result.ignored.push({ point, shape: kind })
  }
  return result
}
