import type Projection from 'ol/proj/Projection.js'
import ImageSource from 'ol/source/Image.js'
import type { PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { basePixelsPerMm, type ExtentMm, renderRegion } from '@/pdf/renderRegion'

/**
 * Extra area rendered around the view on each side, as a fraction of the view size.
 * OL reuses the image while the view stays inside it, so small pans don't re-render.
 */
const DETAIL_PADDING = 0.25

/**
 * OpenLayers image source that re-renders the visible part of a PDF page with
 * pdf.js at the current resolution, so vector maps stay sharp at any zoom.
 */
export function createPdfDetailSource(
  page: PDFPageProxy,
  pageSizeMm: [number, number],
  projection: Projection,
): ImageSource {
  let current: RenderTask | null = null

  return new ImageSource({
    projection,
    loader: async (extent, resolution, pixelRatio) => {
      // A newer view supersedes any render still in flight.
      current?.cancel()
      const padX = (extent[2] - extent[0]) * DETAIL_PADDING
      const padY = (extent[3] - extent[1]) * DETAIL_PADDING
      const padded: ExtentMm = [extent[0] - padX, extent[1] - padY, extent[2] + padX, extent[3] + padY]
      const { task, promise } = renderRegion(page, pageSizeMm, padded, resolution, pixelRatio)
      current = task
      const region = await promise
      if (current === task) current = null
      return { image: region.image, extent: region.extent, resolution: region.resolution }
    },
  })
}

export interface PdfBaseSource {
  source: ImageSource
  /** Device pixels per paper mm of the base image. */
  pxPerMm: number
  /** Resolves when the whole page has been rendered. */
  ready: Promise<void>
  /** Cancels the render if it is still running. */
  cancel: () => void
}

/**
 * Renders the whole page once, eagerly, and keeps it. Panning and zooming within
 * its resolution then never needs a new render.
 */
export function createPdfBaseSource(
  page: PDFPageProxy,
  pageSizeMm: [number, number],
  projection: Projection,
): PdfBaseSource {
  const pxPerMm = basePixelsPerMm(pageSizeMm)
  const [w, h] = pageSizeMm
  // pixelRatio 1 with resolution 1/pxPerMm → exactly pxPerMm device pixels per mm.
  const { task, promise } = renderRegion(page, pageSizeMm, [0, 0, w, h], 1 / pxPerMm, 1)
  const image = promise.then((region) => ({
    image: region.image,
    extent: region.extent,
    resolution: region.resolution,
    pixelRatio: 1,
  }))
  // Cancelled before OL asked for it (e.g. the page or map was replaced): nobody is waiting.
  image.catch(() => {})

  return {
    // A loader without parameters makes the source static: OL loads it once and keeps it.
    source: new ImageSource({ projection, loader: () => image }),
    pxPerMm,
    ready: promise.then(() => undefined),
    cancel: () => task?.cancel(),
  }
}
