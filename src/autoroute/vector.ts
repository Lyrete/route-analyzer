import type { Coord } from '@/geo/leg'
import { MM_PER_PT } from '@/geo/scale'
import { markDeckSides } from './decks'
import { createGrid, type TerrainGrid } from './grid'
import { fillRings, type Ring, strokeLines } from './rasterize'
import { calibrate, type ColourMeaning, IOF_MEANING, isStricter, parseHex, Terrain } from './terrain'
import {
  type Dash,
  findUnderpasses,
  UNDERPASS_DASH_MAX_MM,
  UNDERPASS_LINE_MAX_MM,
  UNDERPASS_LINE_MIN_MM,
} from './underpass'

/** pdf.js operator ids used here (pass `OPS` from pdfjs-dist). */
export interface PdfOps {
  save: number
  restore: number
  transform: number
  paintFormXObjectBegin: number
  paintFormXObjectEnd: number
  setStrokeRGBColor: number
  setFillRGBColor: number
  setFillColorN: number
  setStrokeColorN: number
  setLineWidth: number
  setDash: number
  constructPath: number
  clip: number
  eoClip: number
  fill: number
  eoFill: number
  stroke: number
  closeStroke: number
  fillStroke: number
  eoFillStroke: number
  closeFillStroke: number
  closeEOFillStroke: number
  endPath: number
}

export interface OperatorList {
  fnArray: ArrayLike<number>
  argsArray: unknown[][]
}

/** Where the course overprint is, so its purple can be told from out-of-bounds purple. */
export interface CourseShape {
  /** Start, controls, finish (page mm). */
  controls: readonly Coord[]
  /** Control circle radius (page mm). */
  radius: number
  /** Start triangle centre-to-corner and finish outer radius (page mm). */
  startRadius: number
  finishRadius: number
  /** Control number height (page mm), for telling numbers from other purple in images. */
  numberHeight?: number
}

export interface VectorOptions {
  pageSizeMm: readonly [number, number]
  pxPerMm: number
  /** Black lines at least this wide (page mm) are uncrossable walls/fences. */
  uncrossableWidthMm: number
  /**
   * Thinner black lines are edges and outlines (paved areas, buildings), not walls: the areas
   * on either side already say whether you can go there.
   */
  minWallWidthMm: number
  course?: CourseShape
}

/** What a colour was read as, for the debug summary. */
export interface ColourUse {
  hex: string
  match: string
  distance: number
  meaning: ColourMeaning
  fills: number
  strokes: number
  patterns: number
}

// pdf.js path data (DrawOPS).
const MOVE = 0
const LINE = 1
const CURVE = 2
const QUAD = 3
const CLOSE = 4

type Matrix = number[]
const multiply = (a: Matrix, b: ArrayLike<number>): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]

/** A clip region: inside cells of a bounding box. */
interface Clip {
  x0: number
  y0: number
  w: number
  h: number
  inside: Uint8Array
}

interface State {
  ctm: Matrix
  fill: string | null
  /** Colours of the current fill pattern, if the fill is a pattern. */
  fillPattern: string[] | null
  /** The fill pattern is the stripes of an area runnable at lower level. */
  fillStripes: boolean
  stroke: string | null
  lineWidth: number
  dashed: boolean
  /** Longest dash or gap of the dash pattern (page mm). */
  dashMaxMm: number
  clip: Clip | null
}

/** Distance from `p` to segment ab. */
function segmentDistance(p: Coord, a: Coord, b: Coord): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** Whether every point lies on the course overprint: control circles, start, finish or leg lines. */
export function onCourse(points: readonly Coord[], course: CourseShape, tolerance: number): boolean {
  const { controls, radius, startRadius, finishRadius } = course
  const last = controls.length - 1
  const fits = (p: Coord) => {
    for (let i = 0; i <= last; i++) {
      const d = Math.hypot(p[0] - controls[i][0], p[1] - controls[i][1])
      if (i === 0 && d <= startRadius + tolerance) return true
      if (i === last && d <= finishRadius + tolerance) return true
      // Circles are drawn at various sizes; anything this close to a control belongs to it.
      if (d <= radius * 1.5 + tolerance) return true
      if (i > 0 && segmentDistance(p, controls[i - 1], controls[i]) <= tolerance) return true
    }
    return false
  }
  return points.length > 0 && points.every(fits)
}

/**
 * Reads a vector PDF page's drawing operations into a terrain grid covering the page. Each
 * path is redrawn in its terrain class, in drawing order; text is skipped, so labels and
 * control numbers don't interfere.
 */
export function vectorTerrain(ops: OperatorList, OPS: PdfOps, opts: VectorOptions) {
  const [pageW, pageH] = opts.pageSizeMm
  const grid = createGrid([0, 0, pageW, pageH], opts.pxPerMm)
  const { width, height, cells } = grid
  const k = MM_PER_PT * opts.pxPerMm
  const match = calibrate(colourCounts(ops, OPS))
  const uses = new Map<string, ColourUse>()

  const meaningOf = (hex: string, kind: 'fills' | 'strokes' | 'patterns'): ColourMeaning => {
    let use = uses.get(hex)
    if (!use) {
      const m = match(...parseHex(hex))
      use = {
        hex,
        match: m.id,
        distance: Math.round(m.distance * 10) / 10,
        meaning: IOF_MEANING[m.id],
        fills: 0,
        strokes: 0,
        patterns: 0,
      }
      uses.set(hex, use)
    }
    use[kind]++
    return use.meaning
  }

  let st: State = {
    ctm: [1, 0, 0, 1, 0, 0],
    fill: '#000000',
    fillPattern: null,
    fillStripes: false,
    stroke: '#000000',
    lineWidth: 1,
    dashed: false,
    dashMaxMm: 0,
    clip: null,
  }
  const stack: State[] = []
  let pendingClip: 'nonzero' | 'evenodd' | null = null

  /** Page points → cell coordinates. */
  const toCell = (x: number, y: number): [number, number] => {
    const m = st.ctm
    return [(m[0] * x + m[2] * y + m[4]) * k, height - (m[1] * x + m[3] * y + m[5]) * k]
  }
  const cellToMm = (cx: number, cy: number): Coord => [cx / opts.pxPerMm, (height - cy) / opts.pxPerMm]

  /** Path data → subpaths in cell coordinates (curves flattened). */
  const subpathsOf = (data: ArrayLike<number>) => {
    const out: { points: Ring; closed: boolean }[] = []
    let cur: Ring = []
    let closed = false
    let px = 0
    let py = 0
    const finish = () => {
      if (cur.length >= 2) out.push({ points: cur, closed })
      cur = []
      closed = false
    }
    for (let i = 0; i < data.length;) {
      const op = data[i++]
      if (op === MOVE) {
        finish()
        ;[px, py] = toCell(data[i], data[i + 1])
        cur.push(px, py)
        i += 2
      } else if (op === LINE) {
        ;[px, py] = toCell(data[i], data[i + 1])
        cur.push(px, py)
        i += 2
      } else if (op === CURVE || op === QUAD) {
        const n = op === CURVE ? 3 : 2
        const pts = [[px, py]]
        for (let j = 0; j < n; j++) pts.push(toCell(data[i + 2 * j], data[i + 2 * j + 1]))
        i += 2 * n
        const steps = 8
        for (let s = 1; s <= steps; s++) {
          const t = s / steps
          // de Casteljau
          let level = pts
          while (level.length > 1)
            level = level
              .slice(1)
              .map((p, j) => [level[j][0] + (p[0] - level[j][0]) * t, level[j][1] + (p[1] - level[j][1]) * t])
          cur.push(level[0][0], level[0][1])
        }
        ;[px, py] = pts[pts.length - 1]
      } else if (op === CLOSE) {
        closed = true
        const sx = cur[0]
        const sy = cur[1]
        finish()
        if (sx !== undefined) {
          px = sx
          py = sy
        }
      } else break
    }
    finish()
    return out
  }

  const inClip = (x: number, y: number) => {
    const c = st.clip
    if (!c) return true
    const cx = x - c.x0
    const cy = y - c.y0
    return cx >= 0 && cy >= 0 && cx < c.w && cy < c.h && c.inside[cy * c.w + cx] === 1
  }

  /**
   * Writes `terrain` to the cells of a span. `stricter`: only where it is stricter than what is
   * there; `better`: only where it is less strict.
   */
  const paint = (terrain: Terrain, mode: 'always' | 'stricter' | 'better') => (y: number, x0: number, x1: number) => {
    const row = y * width
    for (let x = x0; x < x1; x++) {
      if (!inClip(x, y)) continue
      const i = row + x
      if (mode === 'stricter' && !isStricter(terrain, cells[i] as Terrain)) continue
      if (mode === 'better' && cells[i] !== Terrain.Outside && !isStricter(cells[i] as Terrain, terrain)) continue
      cells[i] = terrain
    }
  }

  const applyClip = (subpaths: { points: Ring }[], evenOdd: boolean) => {
    const rings = subpaths.map((s) => s.points)
    const xs = rings.flatMap((r) => r.filter((_, i) => i % 2 === 0))
    const ys = rings.flatMap((r) => r.filter((_, i) => i % 2 === 1))
    let x0 = Math.max(0, Math.floor(Math.min(...xs)))
    let y0 = Math.max(0, Math.floor(Math.min(...ys)))
    let x1 = Math.min(width, Math.ceil(Math.max(...xs)) + 1)
    let y1 = Math.min(height, Math.ceil(Math.max(...ys)) + 1)
    const prev = st.clip
    if (prev) {
      x0 = Math.max(x0, prev.x0)
      y0 = Math.max(y0, prev.y0)
      x1 = Math.min(x1, prev.x0 + prev.w)
      y1 = Math.min(y1, prev.y0 + prev.h)
    }
    const w = Math.max(0, x1 - x0)
    const h = Math.max(0, y1 - y0)
    const inside = new Uint8Array(w * h)
    if (w && h) {
      fillRings(rings, evenOdd, width, height, (y, sx0, sx1) => {
        if (y < y0 || y >= y1) return
        for (let x = Math.max(sx0, x0); x < Math.min(sx1, x1); x++) {
          if (inClip(x, y)) inside[(y - y0) * w + (x - x0)] = 1
        }
      })
    }
    st = { ...st, clip: { x0, y0, w, h, inside } }
  }

  const fillPath = (subpaths: { points: Ring }[], evenOdd: boolean) => {
    const rings = subpaths.map((s) => s.points)
    if (st.fillPattern && st.fillStripes) {
      // Area runnable at lower level: the area's own fill (drawn before) is the ground at both levels.
      const mask = (grid.twoLevel ??= new Uint8Array(cells.length))
      fillRings(rings, evenOdd, width, height, (y, x0, x1) => {
        for (let x = x0; x < x1; x++) if (inClip(x, y)) mask[y * width + x] = 1
      })
      return
    }
    if (st.fillPattern) {
      // Hatching and dot screens: only where they make the ground worse (white screens are decoration).
      for (const hex of st.fillPattern) {
        const meaning = meaningOf(hex, 'patterns')
        const terrain = meaning === 'purple' || meaning === 'black' ? Terrain.Impassable : meaning
        if (typeof terrain !== 'number' || terrain === Terrain.Forest) continue
        fillRings(rings, evenOdd, width, height, paint(terrain, 'stricter'))
      }
      return
    }
    if (!st.fill) return
    const meaning = meaningOf(st.fill, 'fills')
    if (meaning === 'contour') return
    // White knock-outs behind control numbers belong to the overprint.
    if (meaning === Terrain.Forest && opts.course && isNumberHalo(pointsMm(subpaths), opts.course)) return
    if (meaning === 'purple') {
      if (opts.course && onCourse(pointsMm(subpaths), opts.course, 0.6)) return
      return fillRings(rings, evenOdd, width, height, paint(Terrain.Impassable, 'always'))
    }
    // Black areas are small point symbols (pillars, monuments): obstacles.
    const terrain = meaning === 'black' ? Terrain.Impassable : meaning
    fillRings(rings, evenOdd, width, height, paint(terrain, 'always'))
  }

  const pointsMm = (subpaths: { points: Ring }[]) =>
    subpaths.flatMap((s) => {
      const out: Coord[] = []
      for (let i = 0; i < s.points.length; i += 2) out.push(cellToMm(s.points[i], s.points[i + 1]))
      return out
    })

  const strokePath = (subpaths: { points: Ring; closed: boolean }[]) => {
    if (!st.stroke) return
    const m = st.ctm
    const widthMm = st.lineWidth * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) * MM_PER_PT
    const widthCells = widthMm * opts.pxPerMm
    const meaning = meaningOf(st.stroke, 'strokes')
    if (isNorthLine(subpaths)) return
    if (meaning === Terrain.Forest && opts.course && isNumberHalo(pointsMm(subpaths), opts.course)) return
    const stroke = (terrain: Terrain, mode: 'always' | 'stricter' | 'better') =>
      strokeLines(subpaths, widthCells, width, height, paint(terrain, mode))
    if (meaning === 'contour') return
    if (meaning === 'purple') {
      // Course lines and circles are thin (0.35 mm); the course planner's uncrossable walls and
      // boundaries are drawn wider (0.7 mm) and stay barriers even beside a control or a leg.
      if (widthMm <= COURSE_LINE_MAX_MM && opts.course && onCourse(pointsMm(subpaths), opts.course, 0.6)) return
      // Out-of-bounds hatching is drawn as lines clipped to the area: the whole area is closed,
      // not only the lines (a gap between the hatching and a wall is no way through).
      if (widthMm <= HATCH_MAX_MM && st.clip && st.clip.w * st.clip.h < (width * height) / 4) closeClipArea(st.clip)
      return stroke(Terrain.Impassable, 'always')
    }
    if (meaning === 'black') {
      if (widthMm >= UNDERPASS_LINE_MIN_MM && widthMm <= UNDERPASS_LINE_MAX_MM) collectUnderpassDashes(subpaths)
      // Dashed black lines are paths and boundaries: passable.
      if (st.dashed) return
      if (widthMm < opts.uncrossableWidthMm && (widthMm < opts.minWallWidthMm || isPointSymbol(subpaths))) return
      const terrain = widthMm >= opts.uncrossableWidthMm ? Terrain.Impassable : Terrain.ThinBarrier
      const draw = paint(terrain, 'stricter')
      return strokeLines(subpaths, widthCells, width, height, (y, x0, x1) => {
        draw(y, x0, x1)
        for (let x = x0; x < x1; x++) if (inClip(x, y)) wallLines[y * width + x] = 1
      })
    }
    if (meaning === Terrain.Impassable) {
      // Thin water or vegetation lines (small streams, hedges drawn thin) can be crossed.
      return stroke(widthMm >= opts.uncrossableWidthMm ? Terrain.Impassable : Terrain.ThinBarrier, 'stricter')
    }
    // Lines in area colours (narrow paved paths, area edges) only make the ground better.
    stroke(meaning, 'better')
  }

  /** Magnetic north lines: long, straight, single segments (in any colour). */
  const isNorthLine = (subpaths: { points: Ring }[]) =>
    subpaths.length === 1 &&
    subpaths[0].points.length === 4 &&
    Math.hypot(subpaths[0].points[2] - subpaths[0].points[0], subpaths[0].points[3] - subpaths[0].points[1]) /
      opts.pxPerMm >
      NORTH_LINE_MIN_MM

  /** Cells of black wall lines, as opposed to filled areas such as buildings. */
  const wallLines = new Uint8Array(grid.cells.length)
  // Short dashes and finely dashed lines: maybe the sides of underpasses.
  const underpassDashes: Dash[] = []
  const underpassLines: Dash[] = []
  const collectUnderpassDashes = (subpaths: { points: Ring }[]) => {
    const fine = st.dashed && st.dashMaxMm <= UNDERPASS_DASH_MAX_MM
    if (st.dashed && !fine) return
    for (const { points } of subpaths) {
      const a = cellToMm(points[0], points[1])
      const b = cellToMm(points[points.length - 2], points[points.length - 1])
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (fine) underpassLines.push({ a, b })
      else if (length > 0 && length <= UNDERPASS_DASH_MAX_MM) underpassDashes.push({ a, b })
    }
  }
  const closedClips = new WeakSet<Clip>()
  const closeClipArea = (clip: Clip) => {
    if (closedClips.has(clip)) return
    closedClips.add(clip)
    // One cell wider, so the area meets the walls it is drawn against without a gap.
    for (let y = 0; y < clip.h; y++) {
      for (let x = 0; x < clip.w; x++) {
        if (!clip.inside[y * clip.w + x]) continue
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const cx = clip.x0 + x + dx
            const cy = clip.y0 + y + dy
            if (cx >= 0 && cy >= 0 && cx < width && cy < height) cells[cy * width + cx] = Terrain.Impassable
          }
        }
      }
    }
  }

  /** Small black point symbols (crosses, special objects) aren't walls. */
  const isPointSymbol = (subpaths: { points: Ring }[]) => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity
    for (const { points } of subpaths) {
      for (let i = 0; i < points.length; i += 2) {
        x0 = Math.min(x0, points[i])
        x1 = Math.max(x1, points[i])
        y0 = Math.min(y0, points[i + 1])
        y1 = Math.max(y1, points[i + 1])
      }
    }
    return Math.hypot(x1 - x0, y1 - y0) / opts.pxPerMm < POINT_SYMBOL_MAX_MM
  }

  const { fnArray, argsArray } = ops
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]
    const args = argsArray[i]
    switch (fn) {
      case OPS.save:
        stack.push(st)
        st = { ...st }
        break
      case OPS.restore:
        st = stack.pop() ?? st
        break
      case OPS.paintFormXObjectBegin:
        stack.push(st)
        st = { ...st }
        if (args[0]) st.ctm = multiply(st.ctm, args[0] as ArrayLike<number>)
        break
      case OPS.paintFormXObjectEnd:
        st = stack.pop() ?? st
        break
      case OPS.transform:
        st.ctm = multiply(st.ctm, args as unknown as ArrayLike<number>)
        break
      case OPS.setFillRGBColor:
        st.fill = args[0] as string
        st.fillPattern = null
        break
      case OPS.setStrokeRGBColor:
        st.stroke = args[0] as string
        break
      case OPS.setFillColorN:
        if (args[0] === 'TilingPattern') {
          st.fillPattern = patternColours(args[2] as OperatorList, OPS)
          st.fillStripes = isLowerLevelStripes(args[2] as OperatorList, OPS)
        } else st.fill = null
        break
      case OPS.setStrokeColorN:
        st.stroke = null
        break
      case OPS.setLineWidth:
        st.lineWidth = args[0] as number
        break
      case OPS.setDash:
        st.dashed = (args[0] as unknown[]).length > 0
        {
          const m = st.ctm
          const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) * MM_PER_PT
          st.dashMaxMm = Math.max(0, ...(args[0] as number[])) * scale
        }
        break
      case OPS.clip:
        pendingClip = 'nonzero'
        break
      case OPS.eoClip:
        pendingClip = 'evenodd'
        break
      case OPS.constructPath: {
        const [paintOp, [data]] = args as [number, [ArrayLike<number>]]
        const subpaths = data ? subpathsOf(data) : []
        if (paintOp === OPS.fill || paintOp === OPS.fillStroke || paintOp === OPS.closeFillStroke)
          fillPath(subpaths, false)
        if (paintOp === OPS.eoFill || paintOp === OPS.eoFillStroke || paintOp === OPS.closeEOFillStroke)
          fillPath(subpaths, true)
        if (
          paintOp === OPS.stroke ||
          paintOp === OPS.closeStroke ||
          paintOp === OPS.fillStroke ||
          paintOp === OPS.eoFillStroke ||
          paintOp === OPS.closeFillStroke ||
          paintOp === OPS.closeEOFillStroke
        ) {
          const close =
            paintOp === OPS.closeStroke || paintOp === OPS.closeFillStroke || paintOp === OPS.closeEOFillStroke
          strokePath(close ? subpaths.map((s) => ({ ...s, closed: true })) : subpaths)
        }
        if (pendingClip) {
          applyClip(subpaths, pendingClip === 'evenodd')
          pendingClip = null
        }
        break
      }
    }
  }

  fillEnclosedOutside(grid)
  if (grid.twoLevel) markDeckSides(grid, wallLines)
  const underpasses = findUnderpasses(underpassDashes, underpassLines)
  if (underpasses.length) grid.underpasses = underpasses
  return {
    grid,
    colours: [...uses.values()].sort((a, b) => b.fills + b.strokes + b.patterns - (a.fills + a.strokes + a.patterns)),
  }
}

/** Purple lines up to this wide (page mm) inside a clip are out-of-bounds hatching. */
const HATCH_MAX_MM = 0.3
/** Purple lines up to this wide (page mm) can be course lines; wider ones are forbidden lines. */
const COURSE_LINE_MAX_MM = 0.5
/** Thin black drawings no bigger than this (page mm) are point symbols. */
const POINT_SYMBOL_MAX_MM = 1.2
/** A straight line at least this long (page mm) is a magnetic north line. */
const NORTH_LINE_MIN_MM = 60
/** Control number knock-outs: small white shapes this close to a control (page mm). */
const HALO_MAX_SIZE_MM = 14
const HALO_MAX_DISTANCE_MM = 16

function isNumberHalo(points: readonly Coord[], course: CourseShape): boolean {
  if (!points.length) return false
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  if (Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > HALO_MAX_SIZE_MM) return false
  return course.controls.some((c) => points.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) <= HALO_MAX_DISTANCE_MM))
}

/**
 * Unpainted paper inside the map is white, which is runnable forest in both standards: only
 * unpainted cells connected to the edge of the page are off the map.
 */
function fillEnclosedOutside(grid: TerrainGrid) {
  const { width, height, cells } = grid
  const outside = new Uint8Array(cells.length)
  const queue: number[] = []
  const visit = (i: number) => {
    if (cells[i] === Terrain.Outside && !outside[i]) {
      outside[i] = 1
      queue.push(i)
    }
  }
  for (let x = 0; x < width; x++) {
    visit(x)
    visit((height - 1) * width + x)
  }
  for (let y = 0; y < height; y++) {
    visit(y * width)
    visit(y * width + width - 1)
  }
  while (queue.length) {
    const i = queue.pop()!
    const x = i % width
    if (x > 0) visit(i - 1)
    if (x < width - 1) visit(i + 1)
    if (i >= width) visit(i - width)
    if (i < cells.length - width) visit(i + width)
  }
  for (let i = 0; i < cells.length; i++) if (cells[i] === Terrain.Outside && !outside[i]) cells[i] = Terrain.Forest
}

/** How often each colour is set (for calibrating the palette to the map). */
function colourCounts(ops: OperatorList, OPS: PdfOps) {
  const counts = new Map<string, number>()
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i]
    if (fn === OPS.setFillRGBColor || fn === OPS.setStrokeRGBColor) {
      const hex = ops.argsArray[i][0] as string
      counts.set(hex, (counts.get(hex) ?? 0) + 1)
    }
  }
  return [...counts].map(([hex, weight]) => ({ rgb: parseHex(hex), weight }))
}

/**
 * Whether a tiling pattern is the stripes of Area runnable at lower level (ISSprOM 512.3):
 * parallel white lines and nothing else.
 */
function isLowerLevelStripes(list: OperatorList | undefined, OPS: PdfOps): boolean {
  if (!list) return false
  let lines = 0
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i]
    const args = list.argsArray[i]
    if (fn === OPS.setFillRGBColor || fn === OPS.setStrokeRGBColor) {
      if ((args[0] as string).toLowerCase() !== '#ffffff') return false
    } else if (fn === OPS.constructPath) {
      const paintOp = args[0] as number
      if (paintOp === OPS.endPath) continue
      if (paintOp !== OPS.stroke) return false
      lines++
    }
  }
  return lines >= 2
}

/** Colours a tiling pattern draws with. */
function patternColours(list: OperatorList | undefined, OPS: PdfOps): string[] {
  if (!list) return []
  const out = new Set<string>()
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i]
    if (fn === OPS.setFillRGBColor || fn === OPS.setStrokeRGBColor) out.add(list.argsArray[i][0] as string)
  }
  return [...out]
}

export type { TerrainGrid }
