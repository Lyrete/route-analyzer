import type { PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { MM_PER_PT } from '@/geo/scale'

/** [minX, minY, maxX, maxY] in page millimetres, y pointing up. */
export type ExtentMm = [number, number, number, number]

/** Keep canvases well below browser limits (area and side length). */
const MAX_PIXELS = 4096 * 4096
const MAX_SIDE = 8192

/** Upper limit for the whole-page base image: ~400 dpi. Beyond this the detail layer takes over. */
const MAX_BASE_PX_PER_MM = 16

/**
 * Resolution (device px per paper mm) for rendering the whole page once, within the
 * canvas budget. A4 gets the 400 dpi cap; A3 ≈ 11.6 px/mm (≈ 300 dpi).
 */
export function basePixelsPerMm([w, h]: [number, number]): number {
  return Math.min(MAX_BASE_PX_PER_MM, Math.sqrt(MAX_PIXELS / (w * h)), MAX_SIDE / w, MAX_SIDE / h)
}

export interface RenderedRegion {
  image: HTMLCanvasElement
  /** Extent actually rendered (requested extent clipped to the page). */
  extent: ExtentMm
  /** Map units (mm) per CSS pixel actually used. */
  resolution: number
}

/**
 * Renders the part of `page` inside `extent` at `resolution` mm per CSS pixel.
 * Returns the pdf.js task (for cancelling) and a promise for the canvas.
 */
export function renderRegion(
  page: PDFPageProxy,
  pageSizeMm: [number, number],
  extent: ExtentMm,
  resolution: number,
  pixelRatio: number,
): { task: RenderTask | null; promise: Promise<RenderedRegion> } {
  const [pageW, pageH] = pageSizeMm
  const clipped: ExtentMm = [
    Math.max(0, extent[0]),
    Math.max(0, extent[1]),
    Math.min(pageW, extent[2]),
    Math.min(pageH, extent[3]),
  ]
  const widthMm = clipped[2] - clipped[0]
  const heightMm = clipped[3] - clipped[1]

  if (widthMm <= 0 || heightMm <= 0) {
    const empty = document.createElement('canvas')
    empty.width = empty.height = 1
    return { task: null, promise: Promise.resolve({ image: empty, extent, resolution }) }
  }

  // Device pixels per millimetre, reduced if the canvas would get too large.
  let pxPerMm = pixelRatio / resolution
  const shrink = Math.min(
    1,
    Math.sqrt(MAX_PIXELS / (widthMm * pxPerMm * heightMm * pxPerMm)),
    MAX_SIDE / (widthMm * pxPerMm),
    MAX_SIDE / (heightMm * pxPerMm),
  )
  pxPerMm *= shrink

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(widthMm * pxPerMm))
  canvas.height = Math.max(1, Math.round(heightMm * pxPerMm))

  // pdf.js viewport scale is device pixels per PDF point; its y axis points down.
  const viewport = page.getViewport({ scale: pxPerMm * MM_PER_PT })
  const task = page.render({
    canvas,
    viewport,
    background: 'white',
    transform: [1, 0, 0, 1, -clipped[0] * pxPerMm, -(pageH - clipped[3]) * pxPerMm],
  })

  return {
    task,
    promise: task.promise.then(() => ({
      image: canvas,
      extent: clipped,
      // Actual mm per CSS pixel; OL scales the image if this differs from the request.
      resolution: pixelRatio / pxPerMm,
    })),
  }
}
