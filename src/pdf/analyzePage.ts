import { OPS, type PDFPageProxy } from 'pdfjs-dist'

/** Affine matrix [a, b, c, d, e, f] as used by PDF / canvas. */
type Matrix = [number, number, number, number, number, number]

/** Box in PDF user space: [x0, y0, x1, y1]. */
export type Box = [number, number, number, number]

export type MapKind = 'vector' | 'raster' | 'mixed'

export interface PageImage {
  /** Native pixel size; null when pdf.js does not expose it (e.g. repeated tiles). */
  widthPx: number | null
  heightPx: number | null
  /** Bounding box on the page, in PDF points, clipped to the page. */
  bbox: Box
  /** Pixels per inch at the PDF's own size; null if unknown. */
  dpi: number | null
}

export interface PageAnalysis {
  kind: MapKind
  images: PageImage[]
  /** Fraction (0–1) of the page area covered by images (overlaps counted once per image, capped at 1). */
  imageCoverage: number
  /** Fraction of the page covered by the single largest image. */
  largestImageCoverage: number
  /** DPI of the largest image, if known. */
  rasterDpi: number | null
  pathOpCount: number
}

/** Largest image covering at least this much of the page → the map is a raster image. */
const RASTER_THRESHOLD = 0.5
/** Images covering at least this much (but no single dominant one) → mixed content. */
const MIXED_THRESHOLD = 0.05

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

function multiply(m: Matrix, n: Matrix): Matrix {
  // Result applies `m` first, then `n` (PDF `cm` semantics: CTM' = m × CTM).
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ]
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

/** Bounding box of the unit square transformed by `m`. */
function unitSquareBox(m: Matrix): Box {
  const pts = [apply(m, 0, 0), apply(m, 1, 0), apply(m, 0, 1), apply(m, 1, 1)]
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

function intersect(a: Box, b: Box): Box | null {
  const box: Box = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]
  return box[0] < box[2] && box[1] < box[3] ? box : null
}

function area(b: Box): number {
  return (b[2] - b[0]) * (b[3] - b[1])
}

function isMatrix(v: unknown): v is Matrix {
  return (Array.isArray(v) || ArrayBuffer.isView(v)) && (v as ArrayLike<number>).length === 6
}

/**
 * Walks a pdf.js operator list tracking the current transformation matrix and
 * records where images are painted. `pageBox` is `page.view` (PDF user space).
 * `userUnit` scales user-space units to points (normally 1).
 */
export function classifyOperatorList(
  fnArray: ArrayLike<number>,
  argsArray: ArrayLike<unknown>,
  pageBox: Box,
  userUnit = 1,
): PageAnalysis {
  let ctm: Matrix = IDENTITY
  const stack: Matrix[] = []
  const images: PageImage[] = []
  let pathOpCount = 0

  const addImage = (m: Matrix, widthPx: number | null, heightPx: number | null) => {
    const bbox = intersect(unitSquareBox(m), pageBox)
    if (!bbox) return
    // Displayed size of the image's x / y axes, in inches.
    const widthIn = (Math.hypot(m[0], m[1]) * userUnit) / 72
    const heightIn = (Math.hypot(m[2], m[3]) * userUnit) / 72
    let dpi: number | null = null
    if (widthPx && heightPx && widthIn > 0 && heightIn > 0) {
      dpi = Math.min(widthPx / widthIn, heightPx / heightIn)
    }
    images.push({ widthPx, heightPx, bbox, dpi })
  }

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]
    const args = argsArray[i] as unknown[] | null
    switch (fn) {
      case OPS.save:
        stack.push(ctm)
        break
      case OPS.restore:
        ctm = stack.pop() ?? IDENTITY
        break
      case OPS.transform:
        if (args && args.length === 6) ctm = multiply(args as unknown as Matrix, ctm)
        break
      case OPS.paintFormXObjectBegin:
        stack.push(ctm)
        if (args && isMatrix(args[0])) ctm = multiply(Array.from(args[0]) as Matrix, ctm)
        break
      case OPS.paintFormXObjectEnd:
        ctm = stack.pop() ?? IDENTITY
        break
      case OPS.paintImageXObject: {
        // args: [objId, width, height]
        const w = typeof args?.[1] === 'number' ? args[1] : null
        const h = typeof args?.[2] === 'number' ? args[2] : null
        addImage(ctm, w, h)
        break
      }
      case OPS.paintInlineImageXObject: {
        // args: [imgData] with width / height
        const img = args?.[0] as { width?: number; height?: number } | undefined
        addImage(ctm, img?.width ?? null, img?.height ?? null)
        break
      }
      case OPS.paintImageXObjectRepeat: {
        // args: [objId, scaleX, scaleY, positions]
        const [, sx, sy, positions] = (args ?? []) as [unknown, number, number, ArrayLike<number>]
        if (positions) {
          for (let p = 0; p + 1 < positions.length; p += 2) {
            addImage(multiply([sx, 0, 0, sy, positions[p], positions[p + 1]], ctm), null, null)
          }
        }
        break
      }
      case OPS.constructPath:
        pathOpCount++
        break
    }
  }

  const pageArea = area(pageBox)
  let coverage = 0
  let largest: PageImage | null = null
  for (const img of images) {
    coverage += area(img.bbox)
    if (!largest || area(img.bbox) > area(largest.bbox)) largest = img
  }
  const imageCoverage = pageArea > 0 ? Math.min(1, coverage / pageArea) : 0
  const largestImageCoverage = largest && pageArea > 0 ? area(largest.bbox) / pageArea : 0

  let kind: MapKind = 'vector'
  if (largestImageCoverage >= RASTER_THRESHOLD) kind = 'raster'
  else if (imageCoverage >= MIXED_THRESHOLD) kind = 'mixed'

  return {
    kind,
    images,
    imageCoverage,
    largestImageCoverage,
    rasterDpi: largest?.dpi ?? null,
    pathOpCount,
  }
}

export async function analyzePage(page: PDFPageProxy): Promise<PageAnalysis> {
  const opList = await page.getOperatorList()
  return classifyOperatorList(opList.fnArray, opList.argsArray, page.view as Box, page.userUnit ?? 1)
}
