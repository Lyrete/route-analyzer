/**
 * Computes the fastest route for legs of a game course and writes debug images.
 *
 *   bun run autoroute <courseId> [legLabel…]     (all legs when none are given)
 *   … --raster                                    (route on the page rendered as an image)
 *   … --image <file> --dpi <n>                    (route on an image of the page at n dpi)
 *
 * Reads the map (and <map>.routing.json fixes, if any) from public/game-maps/; prints the
 * routes as JSON and writes images to autoroute-out/<courseId>[-raster|-image]/.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { type Canvas, createCanvas, loadImage } from '@napi-rs/canvas'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { type AutoRoute, autoroute, prepareRouting, type RoutingFixesFile } from '@/autoroute/index'
import { type TerrainGrid, toCell } from '@/autoroute/grid'
import { type MapImage, rasterTerrain } from '@/autoroute/raster'
import { Terrain } from '@/autoroute/terrain'
import { vectorTerrain } from '@/autoroute/vector'
import { COURSES } from '@/game/courses'
import { courseLegs } from '@/game/legs'
import { routingFileName } from '@/game/routes'
import type { Coord } from '@/geo/leg'
import { MM_PER_PT } from '@/geo/scale'
import { MAP_STANDARDS } from '@/geo/standards'
import { overprintOnPage } from '@/geo/symbols'

const PX_PER_MM = 8
/**
 * `--raster`: the page is rendered at this many pixels per mm (~400 dpi): about what it takes
 * to tell crossable walls (0.17 mm) from uncrossable ones (0.32 mm) once edges blend.
 */
const RASTER_PX_PER_MM = 16

const TERRAIN_COLOURS: Record<number, [number, number, number]> = {
  [Terrain.Outside]: [255, 255, 255],
  [Terrain.Paved]: [240, 225, 205],
  [Terrain.Open]: [255, 210, 120],
  [Terrain.RoughOpen]: [255, 235, 190],
  [Terrain.Forest]: [235, 245, 235],
  [Terrain.Slow]: [190, 230, 190],
  [Terrain.Walk]: [120, 200, 120],
  [Terrain.Fight]: [40, 150, 60],
  [Terrain.Canopy]: [205, 205, 215],
  [Terrain.ShallowWater]: [150, 220, 250],
  [Terrain.ThinBarrier]: [90, 90, 255],
  [Terrain.Impassable]: [220, 30, 30],
}

function terrainImage(grid: TerrainGrid) {
  const canvas = createCanvas(grid.width, grid.height)
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(grid.width, grid.height)
  for (let i = 0; i < grid.cells.length; i++) {
    const [r, g, b] = TERRAIN_COLOURS[grid.cells[i]]
    // Two-level structures: diagonal stripes.
    const x = i % grid.width
    const y = (i - x) / grid.width
    const stripe = grid.twoLevel?.[i] && (x + y) % 6 < 2
    img.data.set(stripe ? [40, 200, 200, 255] : [r, g, b, 255], i * 4)
  }
  ctx.putImageData(img, 0, 0)
  // Detected underpasses: magenta centre lines.
  ctx.strokeStyle = '#ff00ff'
  ctx.lineWidth = 3
  for (const u of grid.underpasses ?? []) {
    ctx.beginPath()
    ctx.moveTo(...toCell(grid, u.a))
    ctx.lineTo(...toCell(grid, u.b))
    ctx.stroke()
  }
  return canvas
}

// Arguments: course, leg labels, flags.
const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  if (i < 0) return null
  const [, value] = args.splice(i, name === '--raster' ? 1 : 2)
  return value ?? ''
}
const rasterFlag = flag('--raster') !== null
const imageFile = flag('--image')
const dpi = Number(flag('--dpi') ?? 0)
if (imageFile !== null && !(dpi > 0)) {
  console.error('--image needs --dpi <n>')
  process.exit(1)
}
const source = imageFile !== null ? 'image' : rasterFlag ? 'raster' : 'vector'
const [courseId, ...legLabels] = args
const course = COURSES.find((c) => c.id === courseId)
if (!course) {
  console.error(`Unknown course. One of: ${COURSES.map((c) => c.id).join(', ')}`)
  process.exit(1)
}
const standard = MAP_STANDARDS[course.map.standard]
const sizes = overprintOnPage(standard, course.map.scale)

const data = new Uint8Array(readFileSync(new URL(`../public/game-maps/${course.map.file}`, import.meta.url)))
const doc = await getDocument({ data, verbosity: 0 }).promise
const page = await doc.getPage(course.map.page)
const viewport = page.getViewport({ scale: 1 })
const pageSizeMm = [viewport.width * MM_PER_PT, viewport.height * MM_PER_PT] as const
const ops = await page.getOperatorList()

const courseShape = { controls: course.controls, radius: sizes.radius, startRadius: sizes.startRadius, finishRadius: sizes.finishOuter, numberHeight: sizes.numberHeight }
const lineWidths = { uncrossableWidthMm: 0.3, minWallWidthMm: 0.12 }

/** The map as an image: an image file taken as the page at `dpi`, or the page rendered. */
async function mapImage(): Promise<MapImage> {
  if (imageFile !== null) {
    const img = await loadImage(readFileSync(imageFile))
    const canvas = createCanvas(img.width, img.height)
    canvas.getContext('2d').drawImage(img, 0, 0)
    const k = dpi / 25.4
    const { data } = canvas.getContext('2d').getImageData(0, 0, img.width, img.height)
    return { rgba: data, width: img.width, height: img.height, toMap: [1 / k, 0, 0, -1 / k, 0, img.height / k] }
  }
  const vp = page.getViewport({ scale: RASTER_PX_PER_MM * MM_PER_PT })
  const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height))
  await page.render({ canvas: canvas as unknown as Parameters<typeof page.render>[0]['canvas'], viewport: vp, background: 'white' })
    .promise
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  const k = RASTER_PX_PER_MM
  return { rgba: data, width: canvas.width, height: canvas.height, toMap: [1 / k, 0, 0, -1 / k, 0, canvas.height / k] }
}

console.time('terrain')
let grid: TerrainGrid
if (source === 'vector') {
  const result = vectorTerrain(ops, OPS, { pageSizeMm, pxPerMm: PX_PER_MM, ...lineWidths, course: courseShape })
  grid = result.grid
  console.table(result.colours)
} else {
  const image = await mapImage()
  const extentMm = [0, 0, image.width * image.toMap[0], image.height * -image.toMap[3]] as const
  // Images: area edges (0.11 mm) and crossable walls (0.17 mm) split halfway, blended edges blur them.
  grid = rasterTerrain(image, { extentMm, pxPerMm: PX_PER_MM, ...lineWidths, minWallWidthMm: 0.14, course: courseShape }).grid
}
console.timeEnd('terrain')

const outDir = new URL(`../autoroute-out/${course.id}${source === 'vector' ? '' : `-${source}`}/`, import.meta.url)
mkdirSync(outDir, { recursive: true })
const write = (name: string, canvas: Canvas) => writeFileSync(new URL(name, outDir), canvas.toBuffer('image/png'))

// Manual fixes for this map page.
const fixesUrl = new URL(`../public/game-maps/${routingFileName(course.map.file)}`, import.meta.url)
const fixes = existsSync(fixesUrl) ? (JSON.parse(readFileSync(fixesUrl, 'utf8')) as RoutingFixesFile)[String(course.map.page)] : undefined
const routing = prepareRouting(grid, course.map.scale, fixes)
console.log(`Underpasses found: ${grid.underpasses?.length ?? 0} (magenta in terrain.png), linked: ${routing.links.length - (fixes?.links.length ?? 0)}`)
write('terrain.png', terrainImage(grid))

// The map itself, faded, as the background of the leg images.
const mapCanvas = createCanvas(grid.width, grid.height)
await page.render({ canvas: mapCanvas as unknown as Parameters<typeof page.render>[0]["canvas"], viewport: page.getViewport({ scale: PX_PER_MM * MM_PER_PT }), background: 'white' })
  .promise

// Leg labels use an en dash (1–2); accept any dash and either case (1-2, 17-f).
const normalLabel = (label: string) => label.replace(/[-\u2010-\u2015]/g, '-').toUpperCase()
const allLegs = courseLegs(course)
const wanted = new Set(legLabels.map(normalLabel))
const unknown = [...wanted].filter((w) => !allLegs.some((l) => normalLabel(l.label) === w))
if (unknown.length) {
  console.error(`Unknown leg(s): ${unknown.join(', ')}. One of: ${allLegs.map((l) => l.label.replace('–', '-')).join(', ')}`)
  process.exit(1)
}
const legs = allLegs.filter((l) => !wanted.size || wanted.has(normalLabel(l.label)))
type LegResult = { leg: string } & (AutoRoute | { error: string })
const results: LegResult[] = []
for (const leg of legs) {
  console.time(leg.label)
  const route = autoroute(routing, leg.start, leg.end, sizes.radius)
  console.timeEnd(leg.label)
  results.push({ leg: leg.label, ...(route ?? { error: 'no route' }) })
  write(`${leg.label.replace('–', '-')}.png`, legImage(leg.start, leg.end, route?.waypoints ?? null))
}
console.table(
  results.map((r) => ('error' in r ? r : { leg: r.leg, metres: Math.round(r.lengthM), costM: Math.round(r.costM), points: r.waypoints.length })),
)
// Routing some legs keeps the others' earlier results.
const routesUrl = new URL('routes.json', outDir)
const earlier: LegResult[] = wanted.size && existsSync(routesUrl) ? JSON.parse(readFileSync(routesUrl, 'utf8')) : []
const merged = allLegs.flatMap((l) => results.find((r) => r.leg === l.label) ?? earlier.find((r) => r.leg === l.label) ?? [])
writeFileSync(routesUrl, JSON.stringify(merged) + '\n')
console.log(`Routes (JSON) and images in ${outDir.pathname}`)

/** The leg's area of the map with the route on top. */
function legImage(start: Coord, end: Coord, waypoints: Coord[] | null) {
  const pad = 25 // mm
  const xs = [start[0], end[0], ...(waypoints ?? []).map((p) => p[0])]
  const ys = [start[1], end[1], ...(waypoints ?? []).map((p) => p[1])]
  const [x0, y0] = toCell(grid, [Math.min(...xs) - pad, Math.max(...ys) + pad])
  const [x1, y1] = toCell(grid, [Math.max(...xs) + pad, Math.min(...ys) - pad])
  const left = Math.max(0, Math.floor(x0))
  const top = Math.max(0, Math.floor(y0))
  const w = Math.min(grid.width, Math.ceil(x1)) - left
  const h = Math.min(grid.height, Math.ceil(y1)) - top
  const canvas = createCanvas(w, h)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(mapCanvas, -left, -top)
  ctx.fillStyle = 'rgba(255,255,255,0.35)'
  ctx.fillRect(0, 0, w, h)
  const at = (p: Coord) => {
    const [x, y] = toCell(grid, p)
    return [x - left, y - top] as const
  }
  ctx.lineWidth = 3
  ctx.strokeStyle = '#a626ff'
  for (const p of [start, end]) {
    ctx.beginPath()
    ctx.arc(...at(p), sizes.radius * PX_PER_MM, 0, 2 * Math.PI)
    ctx.stroke()
  }
  if (waypoints) {
    ctx.strokeStyle = 'rgba(37,99,235,0.9)'
    ctx.lineWidth = 4
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(...at(start))
    for (const p of [...waypoints, end]) ctx.lineTo(...at(p))
    ctx.stroke()
  }
  return canvas
}
