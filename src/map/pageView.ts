import View from 'ol/View.js'
import type ImageLayer from 'ol/layer/Image.js'
import Projection from 'ol/proj/Projection.js'
import type ImageSource from 'ol/source/Image.js'
import type { PDFPageProxy } from 'pdfjs-dist'
import { createPdfBaseSource, createPdfDetailSource } from './pdfImageSource'

let projectionCounter = 0

/** A view of a PDF page in page millimetres (rotatable, not past the page). */
export function createPageView([w, h]: [number, number], codePrefix: string) {
  const extent = [0, 0, w, h]
  const projection = new Projection({ code: `${codePrefix}-${++projectionCounter}`, units: 'pixels', extent })
  const view = new View({
    projection,
    extent,
    constrainOnlyCenter: true,
    showFullExtent: true,
    // Rotated only from code (rotate interactions are disabled).
    constrainRotation: false,
    maxResolution: Math.max(w, h) / 100, // whole page in ~100 px
    minResolution: 0.002, // 500 px per paper mm
  })
  return { view, projection, extent }
}

/**
 * Shows a PDF page on two layers: the whole page rendered once (no pop-in when panning), and
 * sharp renders on demand once zoomed past it. `nativePxPerMm` (a raster map's own resolution)
 * leaves out the sharp renders when they couldn't show more than the base image.
 */
export function showPdfPage(
  layers: { base: ImageLayer<ImageSource>; detail: ImageLayer<ImageSource> },
  page: PDFPageProxy,
  pageSizeMm: [number, number],
  projection: Projection,
  opts: { nativePxPerMm?: number | null } = {},
): { ready: Promise<void>; cancel: () => void } {
  const base = createPdfBaseSource(page, pageSizeMm, projection)
  layers.base.setSource(base.source)
  // Until the base image is ready, the detail layer covers every zoom level.
  layers.detail.setSource(createPdfDetailSource(page, pageSizeMm, projection))
  layers.detail.setMaxResolution(Infinity)
  layers.detail.setVisible(true)

  let cancelled = false
  base.ready
    .then(() => {
      if (cancelled) return
      const native = opts.nativePxPerMm
      if (native != null && native <= base.pxPerMm) layers.detail.setVisible(false)
      // Only render details once the base image would be upscaled on screen.
      else layers.detail.setMaxResolution(window.devicePixelRatio / base.pxPerMm)
    })
    .catch(() => {
      // Cancelled or failed: keep using the detail layer at all zoom levels.
    })

  return {
    ready: base.ready,
    cancel: () => {
      cancelled = true
      base.cancel()
    },
  }
}
