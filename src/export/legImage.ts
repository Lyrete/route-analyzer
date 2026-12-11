import type { PDFPageProxy } from 'pdfjs-dist'
import { placeLabels } from '@/geo/labels'
import { compareRoutes, legUpRotation, rotatedBounds, rotatePoint, routePath, trimLine } from '@/geo/leg'
import { formatDistance, formatScale, lineLength, mmToGround } from '@/geo/scale'
import { OVERPRINT, OVERPRINT_COLOR, symbolOnPage } from '@/geo/symbols'
import { type ExtentMm, renderRegion } from '@/pdf/renderRegion'
import type { Route } from '@/state/store'

export interface LegImageInput {
  page: PDFPageProxy
  pageSizeMm: [number, number]
  start: number[]
  end: number[]
  routes: Route[]
  originalScale: number
  targetScale: number
}

/** Longer side of the map part of the image, in pixels. */
const MAP_PX = 1600
/** Sharpest rendering used (~400 dpi), so tiny legs are not rendered absurdly large. */
const MAX_PX_PER_MM = 16
const MIN_WIDTH_PX = 720
const FONT = '"Geist Variable", system-ui, sans-serif'
const TEXT = '#0a0a0a'
const MUTED = '#71717a'

const pct = (ratio: number) => `${Math.round(ratio * 100)} %`

/**
 * Renders the leg analysis as an image: the map around the leg, rotated so the leg runs
 * from the start (bottom) to the finish (top), with the routes, controls, a north arrow and
 * a comparison table underneath.
 */
export async function renderLegImage(input: LegImageInput): Promise<HTMLCanvasElement> {
  const { page, pageSizeMm, start, end, routes, originalScale, targetScale } = input
  await document.fonts.ready

  // Work in "screen" axes u = rotate(p, -rotation): the leg points straight up (+y).
  const rotation = legUpRotation(start, end)
  const paths = routes.map((r) => routePath(start, r.waypoints, end))
  const radius = symbolOnPage(OVERPRINT.controlDiameter / 2, originalScale, targetScale)
  const lineWidth = symbolOnPage(OVERPRINT.lineWidth, originalScale, targetScale)
  const legLength = Math.hypot(end[0] - start[0], end[1] - start[1])
  const margin = Math.max(radius * 4, legLength * 0.2)

  let [minX, minY, maxX, maxY] = rotatedBounds([start, end, ...paths.flat()], -rotation)
  minX -= margin
  maxX += margin
  minY -= margin
  maxY += margin
  // Not too narrow: the table below needs some width, and a strip of map lacks context.
  const minWidth = (maxY - minY) * 0.6
  if (maxX - minX < minWidth) {
    const grow = (minWidth - (maxX - minX)) / 2
    minX -= grow
    maxX += grow
  }
  const cropW = maxX - minX
  const cropH = maxY - minY
  let k = Math.min(MAP_PX / Math.max(cropW, cropH), MAX_PX_PER_MM) // px per page mm
  if (cropW * k < MIN_WIDTH_PX) k = MIN_WIDTH_PX / cropW
  const mapW = Math.round(cropW * k)
  const mapH = Math.round(cropH * k)

  // Page area under the rotated crop (axis-aligned on the page).
  const corners = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ].map((c) => rotatePoint(c, rotation))
  const xs = corners.map((c) => c[0])
  const ys = corners.map((c) => c[1])
  const region: ExtentMm = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  const rendered = await renderRegion(page, pageSizeMm, region, 1 / k, 1).promise

  const comparison = compareRoutes(routes, start, end, originalScale)
  const rowH = 30
  const footerH = 20 + 26 + comparison.routes.length * rowH + 16
  const canvas = document.createElement('canvas')
  canvas.width = mapW
  canvas.height = mapH + footerH
  const c = canvas.getContext('2d')!

  // Outside the page.
  c.fillStyle = '#e4e4e7'
  c.fillRect(0, 0, mapW, mapH)

  // Page mm → image px: rotate into screen axes, scale (flip y), move the crop to the origin.
  const toMap = () => {
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.translate(-minX * k, maxY * k)
    c.scale(k, -k)
    c.rotate(-rotation)
  }
  const toPx = (p: number[]) => {
    const u = rotatePoint(p, -rotation)
    return [(u[0] - minX) * k, (maxY - u[1]) * k]
  }

  c.save()
  c.beginPath()
  c.rect(0, 0, mapW, mapH)
  c.clip()

  // Map image (its top-left is at (x0, y1) on the page, y pointing down).
  toMap()
  const [x0, , x1, y1] = rendered.extent
  const imgPxPerMm = rendered.image.width / (x1 - x0)
  c.save()
  c.translate(x0, y1)
  c.scale(1 / imgPxPerMm, -1 / imgPxPerMm)
  c.drawImage(rendered.image, 0, 0)
  c.restore()

  const strokePath = (coords: number[][], color: string, widthPx: number, dash?: number[]) => {
    c.beginPath()
    coords.forEach((p, i) => (i === 0 ? c.moveTo(p[0], p[1]) : c.lineTo(p[0], p[1])))
    c.strokeStyle = color
    c.lineWidth = widthPx / k
    c.setLineDash(dash ? dash.map((d) => d / k) : [])
    c.stroke()
  }
  c.lineJoin = 'round'
  c.lineCap = 'round'

  // Overprint: leg line (stopping at the circles) and control circles.
  const leg = trimLine([start, end], radius, radius)
  if (leg.length >= 2) strokePath(leg, OVERPRINT_COLOR, Math.max(1, lineWidth * k))

  // Routes, centre to centre.
  routes.forEach((r, i) => {
    strokePath(paths[i], 'rgba(255,255,255,0.9)', 6)
    strokePath(paths[i], r.color, 3)
  })

  for (const p of [start, end]) {
    c.beginPath()
    c.arc(p[0], p[1], radius, 0, Math.PI * 2)
    c.strokeStyle = OVERPRINT_COLOR
    c.lineWidth = Math.max(1 / k, lineWidth)
    c.setLineDash([])
    c.stroke()
  }

  // Labels and decorations in pixel space.
  c.setTransform(1, 0, 0, 1, 0, 0)
  // Beside the routes, clear of all lines, controls and each other (as on the map).
  const texts = paths.map((p) => formatDistance(mmToGround(lineLength(p), originalScale)))
  c.font = LABEL_FONT
  const placed = placeLabels(
    routes.map((r, i) => ({
      id: r.id,
      path: paths[i].map(toPx),
      width: c.measureText(texts[i]).width + 10,
      height: LABEL_HEIGHT,
    })),
    {
      lines: [[start, end].map(toPx)],
      circles: [start, end].map((p) => ({ center: toPx(p), radius: radius * k + 3 })),
    },
    { gap: 7, padding: 2 },
  )
  routes.forEach((r, i) => {
    const at = placed.get(r.id)
    if (at) label(c, texts[i], at[0], at[1], r.color)
  })
  northArrow(c, mapW - 52, 52, rotatePoint([0, 1], -rotation))
  c.restore()

  // Footer: the comparison table.
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.fillStyle = 'white'
  c.fillRect(0, mapH, mapW, footerH)
  c.fillStyle = '#e4e4e7'
  c.fillRect(0, mapH, mapW, 1)
  const pad = 20
  let y = mapH + 20 + 14
  c.textBaseline = 'alphabetic'
  c.font = `600 15px ${FONT}`
  c.fillStyle = TEXT
  c.fillText(`Straight line ${formatDistance(comparison.straight)}`, pad, y)
  c.font = `400 13px ${FONT}`
  c.fillStyle = MUTED
  const scaleText =
    targetScale === originalScale
      ? `Map ${formatScale(originalScale)}`
      : `Map ${formatScale(originalScale)}, printed at ${formatScale(targetScale)}`
  c.textAlign = 'right'
  c.fillText(scaleText, mapW - pad, y)
  c.textAlign = 'left'
  y += 12

  const lengthX = Math.min(mapW - pad - 260, 300)
  for (const stats of comparison.routes) {
    const route = routes.find((r) => r.id === stats.id)!
    y += rowH
    c.fillStyle = route.color
    c.beginPath()
    c.arc(pad + 6, y - 5, 6, 0, Math.PI * 2)
    c.fill()
    c.font = `500 14px ${FONT}`
    c.fillStyle = TEXT
    c.fillText(ellipsize(c, route.name, lengthX - pad - 30), pad + 22, y)
    c.font = `600 14px ${FONT}`
    c.fillText(formatDistance(stats.length), lengthX, y)
    c.font = `400 13px ${FONT}`
    const shortest = stats.id === comparison.shortestId
    const diff = shortest
      ? routes.length > 1
        ? 'Shortest'
        : ''
      : `+${Math.round(stats.diff)} m (+${pct(stats.diffRatio)})`
    c.fillStyle = shortest ? MUTED : TEXT
    c.fillText(diff, lengthX + 80, y)
    c.fillStyle = MUTED
    c.textAlign = 'right'
    c.fillText(`+${pct(stats.overStraight)} vs straight`, mapW - pad, y)
    c.textAlign = 'left'
  }

  return canvas
}

const LABEL_FONT = `600 13px ${FONT}`
const LABEL_HEIGHT = 19

function label(c: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  c.font = LABEL_FONT
  const w = c.measureText(text).width + 10
  const h = LABEL_HEIGHT
  c.fillStyle = color
  c.fillRect(x - w / 2, y - h / 2, w, h)
  c.fillStyle = 'white'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(text, x, y + 1)
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
}

/** Arrow pointing to map north; `north` is the north direction in screen axes (y up). */
function northArrow(c: CanvasRenderingContext2D, x: number, y: number, north: number[]) {
  const r = 24
  c.save()
  c.translate(x, y)
  c.fillStyle = 'rgba(255,255,255,0.92)'
  c.strokeStyle = '#d4d4d8'
  c.lineWidth = 1
  c.beginPath()
  c.arc(0, 0, r, 0, Math.PI * 2)
  c.fill()
  c.stroke()
  // Canvas y points down; rotate the upward arrow towards north.
  c.rotate(Math.atan2(north[0], north[1]))
  c.fillStyle = TEXT
  c.beginPath()
  c.moveTo(0, -18)
  c.lineTo(8, 10)
  c.lineTo(0, 5)
  c.lineTo(-8, 10)
  c.closePath()
  c.fill()
  // "N" just beyond the tip, upright.
  c.translate(0, -r - 9)
  c.rotate(-Math.atan2(north[0], north[1]))
  c.font = `700 12px ${FONT}`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineWidth = 3
  c.strokeStyle = 'white'
  c.strokeText('N', 0, 0)
  c.fillText('N', 0, 0)
  c.restore()
}

function ellipsize(c: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (c.measureText(text).width <= maxWidth) return text
  let t = text
  while (t.length > 1 && c.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1)
  return `${t}…`
}
