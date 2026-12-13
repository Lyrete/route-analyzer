import type { IofColourId } from '@/geo/iofColours'
import type { Coord } from '@/geo/leg'
import { labOf } from '@/geo/colour'
import { markDeckSides } from './decks'
import { createGrid, forEachComponent, type TerrainGrid } from './grid'
import {
  calibrate,
  type ColourMeaning,
  colourMatcher,
  IOF_MEANING,
  IOF_PALETTE,
  type PaletteEntry,
  type Rgb,
  Terrain,
} from './terrain'
import { type Dash, findUnderpasses, UNDERPASS_DASH_MAX_MM } from './underpass'
import type { CourseShape } from './vector'

/**
 * Image pixel → map millimetres: `[a, b, c, d, e, f]` maps pixel (x, y) to
 * (a·x + c·y + e, b·x + d·y + f), like a canvas transform. Map y points up.
 */
export type Affine = readonly [number, number, number, number, number, number]

/**
 * A map as an image: a rendered PDF page, a PNG or JPEG file, later a photo fitted to the map.
 * Pixel (x, y) covers x…x+1, y…y+1.
 */
export interface MapImage {
  rgba: Uint8ClampedArray
  width: number
  height: number
  toMap: Affine
}

/** What a pixel colour means; 'unknown' colours are filled in from their surroundings. */
export type ColourClassifier = (r: number, g: number, b: number) => ColourMeaning | 'unknown'

/** Colours farther than this (CIEDE2000) from every palette colour are unknown. */
const UNKNOWN_DISTANCE = 30

/**
 * In images, light purple is mostly the blended edges of the overprint: read as purple, so the
 * course overprint is told apart by shape (out-of-bounds areas still end up impassable).
 */
const imageMeaning = (id: IofColourId): ColourMeaning => (id === 'purple50' ? 'purple' : IOF_MEANING[id])

/** Nearest palette colour, without calibrating to the image. */
export function paletteClassifier(palette: readonly PaletteEntry[] = IOF_PALETTE): ColourClassifier {
  const match = colourMatcher(palette)
  return (r, g, b) => {
    const m = match(r, g, b)
    return m.distance > UNKNOWN_DISTANCE ? 'unknown' : imageMeaning(m.id)
  }
}

const CLUSTERS = 24
const SAMPLES = 40000
const KMEANS_ROUNDS = 12
/** A pixel is clean (not an edge blend) when its 4 neighbours differ by at most this (sum of RGB). */
const CLEAN_MAX_DIFF = 24

/**
 * Calibrates the palette to the image: clusters its clean colours (k-means in Lab) and matches
 * the clusters to palette colours (`calibrate`), so RGB exports, faded prints and scans with
 * shifted colours still read right. Pixels then take their nearest cluster's meaning.
 */
export function calibratePalette(image: MapImage, palette: readonly PaletteEntry[] = IOF_PALETTE): ColourClassifier {
  const { rgba, width, height } = image
  // Clean pixels, sampled evenly over the whole image (deterministic).
  let samples: Rgb[] = []
  const step = Math.max(1, Math.floor((width * height) / (SAMPLES * 2)))
  for (let i = width + 1; i < width * height - width - 1; i += step) {
    const o = i * 4
    let diff = 0
    for (const n of [i - 1, i + 1, i - width, i + width]) {
      const q = n * 4
      diff = Math.max(diff, Math.abs(rgba[o] - rgba[q]) + Math.abs(rgba[o + 1] - rgba[q + 1]) + Math.abs(rgba[o + 2] - rgba[q + 2]))
    }
    if (diff <= CLEAN_MAX_DIFF) samples.push([rgba[o], rgba[o + 1], rgba[o + 2]])
  }
  if (samples.length > SAMPLES) {
    const stride = samples.length / SAMPLES
    samples = Array.from({ length: SAMPLES }, (_, k) => samples[Math.floor(k * stride)])
  }
  if (samples.length < CLUSTERS) return paletteClassifier(palette)
  const labs = samples.map((s) => labArray(s))
  const centres = seedsByFrequency(samples, CLUSTERS)
  const assign = new Int32Array(labs.length)
  for (let round = 0; round < KMEANS_ROUNDS; round++) {
    const sums = centres.map(() => [0, 0, 0, 0])
    labs.forEach((l, i) => {
      const c = nearest(centres, l)
      assign[i] = c
      sums[c][0] += l[0]
      sums[c][1] += l[1]
      sums[c][2] += l[2]
      sums[c][3]++
    })
    sums.forEach((s, c) => {
      if (s[3]) centres[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]
    })
  }
  // Each cluster's mean colour and size, matched to the palette.
  const rgbSums = centres.map(() => [0, 0, 0, 0])
  samples.forEach((s, i) => {
    const t = rgbSums[assign[i]]
    t[0] += s[0]
    t[1] += s[1]
    t[2] += s[2]
    t[3]++
  })
  const clusters = rgbSums
    .map((t) => ({ rgb: [t[0] / t[3], t[1] / t[3], t[2] / t[3]].map(Math.round) as unknown as Rgb, weight: t[3] }))
    .filter((c) => c.weight > 0)
  const match = calibrate(clusters, palette)
  const meanings = clusters.map((c) => {
    const m = match(...c.rgb)
    return m.distance > UNKNOWN_DISTANCE ? ('unknown' as const) : imageMeaning(m.id)
  })
  const clusterLabs = clusters.map((c) => labArray(c.rgb))
  // Nearest cluster per colour, cached at 5 bits per channel.
  const table = new Int16Array(1 << 15).fill(-1)
  return (r, g, b) => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    let c = table[key]
    if (c < 0) table[key] = c = nearest(clusterLabs, labArray([(r & ~7) + 4, (g & ~7) + 4, (b & ~7) + 4]))
    return meanings[c]
  }
}

const labArray = (rgb: Rgb): number[] => {
  const l = labOf(rgb[0], rgb[1], rgb[2])
  return [l.l, l.a, l.b]
}

function nearest(centres: number[][], p: number[]) {
  let best = 0
  let bestD = Infinity
  for (let c = 0; c < centres.length; c++) {
    const d = (centres[c][0] - p[0]) ** 2 + (centres[c][1] - p[1]) ** 2 + (centres[c][2] - p[2]) ** 2
    if (d < bestD) {
      bestD = d
      best = c
    }
  }
  return best
}

/** Lab distance below which two colours count as the same when seeding clusters. */
const SEED_MIN_DISTANCE = 6

/**
 * Cluster seeds: the most common colours (4 bits per channel), skipping near-duplicates.
 * Maps are mostly flat colours, so these are the map's own colours, not edge blends.
 */
function seedsByFrequency(samples: Rgb[], k: number) {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>()
  for (const [r, g, b] of samples) {
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    bin.n++
    bin.r += r
    bin.g += g
    bin.b += b
    bins.set(key, bin)
  }
  const seeds: number[][] = []
  for (const bin of [...bins.values()].sort((x, y) => y.n - x.n)) {
    const lab = labArray([bin.r / bin.n, bin.g / bin.n, bin.b / bin.n])
    if (seeds.every((s) => Math.hypot(s[0] - lab[0], s[1] - lab[1], s[2] - lab[2]) >= SEED_MIN_DISTANCE)) seeds.push(lab)
    if (seeds.length === k) break
  }
  return seeds
}

export interface RasterOptions {
  /** The grid: map extent [minX, minY, maxX, maxY] (page mm) and cells per mm. */
  extentMm: readonly [number, number, number, number]
  pxPerMm: number
  /** Black lines at least this wide (page mm) are uncrossable walls. */
  uncrossableWidthMm: number
  /** Thinner black lines are edges and outlines, not walls. */
  minWallWidthMm: number
  course?: CourseShape
  /** Default: calibrated to the image (`calibratePalette`). */
  classify?: ColourClassifier
  /** Debugging: called with the pixel classes after each step (see `PIXEL_CLASS_NAMES`). */
  onStep?: (step: string, cls: Uint8Array) => void
}

/** Blended (anti-aliased) purple edges read as purple: lines look this much wider on each side (pixels). */
const EDGE_BLEND_PX = 0.5
/** Pixels this dark (largest channel) and grey (channel spread) are mostly black: ~60% covered. */
const DARK_MAX = 135
const DARK_MAX_CHROMA = 45

// Pixel classes besides the terrain classes (0–11).
const BLACK = 20
const PURPLE = 21
/** Covers what's beneath (course overprint, contours, unknown colours, text): filled in. */
const OVERLAY = 22
/** Wall pixels made from black or purple lines: kept when resampling even if thin. */
export const LINE_FLAG = 0x80
export const PIXEL_CLASS_NAMES: Record<number, string> = { [BLACK]: 'black', [PURPLE]: 'purple', [OVERLAY]: 'overlay' }

/**
 * Magnetic north lines (ISSprOM/ISOM 601): black (0.14 mm) or blue (0.18 mm), straight, parallel
 * and exactly evenly spaced. Lines up to this wide (page mm) are looked at.
 */
const NORTH_LINE_MAX_MM = 0.25
/** The widest north line (page mm): past it (and its blended edge), the line stands alone. */
const NORTH_LINE_WIDTH_MM = 0.18
/** A north line's colours make up at least this share of its pixels. */
const NORTH_COLOUR_SHARE = 0.05
/** A set of north lines has at least this many lines covering this much of their length (page mm)… */
const NORTH_LINES_MIN = 3
const NORTH_LINE_MIN_MM = 60
/**
 * …at least this far apart (page mm; the standards space them 20–30 mm or more: closer, evenly
 * spaced lines are tables), each on the set's spacing within this (page mm).
 */
const NORTH_SPACING_MIN_MM = 15
const NORTH_SPACING_TOLERANCE_MM = 0.3
/** At least this share of the places on the set's spacing between its ends hold a line. */
const NORTH_GRID_FILL = 0.7
/** Lines between them on the same spacing cover at least this much (page mm): short or broken ones. */
const NORTH_LINE_PART_MM = 5
/** North lines are looked for on cells about this big (page mm). */
const NORTH_CELL_MM = 0.2

/** Thin black drawings no bigger than this (page mm) are point symbols or text, not walls. */
const SMALL_BLACK_MM = 1.2
/** Grey blends at the edges of black lines are this narrow (page mm); impassable areas aren't. */
const AREA_MIN_MM = 0.3
/** Gaps in out-of-bounds hatching up to twice this (page mm) are closed. */
const HATCH_CLOSE_MM = 0.25
/** Under the course overprint, out-of-bounds areas are completed across gaps up to twice this (page mm). */
const HATCH_UNDER_COURSE_MM = 0.7
/** Holes in hatching up to this big (page mm²), mostly bordered by it, are part of the area. */
const HATCH_HOLE_MAX_MM2 = 4
const HATCH_HOLE_BORDER = 0.6
/** Course lines and circles: this far (page mm) from their centre lines, with their outlines. */
const COURSE_TOLERANCE_MM = 0.6
/** Purple at least this wide (page mm) is never course overprint (planners' walls are 0.7 mm). */
const COURSE_LINE_MAX_MM = 0.5
/** Black specks inside purple up to about twice this wide (page mm) are bridged when measuring its width. */
const PURPLE_SPECK_MM = 0.1
/**
 * Control numbers: purple shapes no bigger than the number height (with this much room), with
 * strokes thinner than the planners' purple walls (0.7 mm), this close to a control (page mm).
 */
const NUMBER_SIZE_ROOM = 1.3
const NUMBER_HEIGHT_MM = 4
const NUMBER_MAX_DISTANCE_MM = 12
const NUMBER_MAX_STROKE_MM = 0.68
/** Walls may be hidden this far around a control number (page mm): its outline and what it merges with. */
const NUMBER_HIDES_MM = 0.8
/** Hatching: at least this many parallel lines this far apart across (page mm). */
const HATCH_MIN_LINES = 3
const HATCH_SPACING_MM = [0.3, 2]
/** White outlines of the overprint reach this far from it (page mm). */
const OUTLINE_MM = 0.4
/**
 * Walls cut by what's filled in (contours and the like, ~0.25 mm with blended edges) are closed
 * across gaps up to about twice this (page mm); gates (0.3 mm and up) stay open.
 */
const WALL_CLOSE_MM = 0.18
/**
 * Under the course overprint, a wall's two visible ends are joined across a hidden gap up to this
 * long (page mm: a line crossing a wall at a shallow angle, or a circle curving along one, hides a
 * long stretch of it), the way between them leaving the overprint for at most `COURSE_WALL_REACH_MM`.
 */
const COURSE_WALL_HIDDEN_MM = 5
/** Wall pieces at least this big (page mm) are joined; smaller ones are specks. */
const COURSE_WALL_PIECE_MM = 0.5
const COURSE_WALL_REACH_MM = 0.6
/** A wall's direction is taken from its pixels this near (page mm); its other end lies this near its line. */
const WALL_DIRECTION_MM = 0.5
const WALL_IN_LINE_MM = 0.2
/** …plus this much per unit of distance (~6°: a short piece's direction is rough). */
const WALL_IN_LINE_SLOPE = 0.1
/** Directions to look for a hidden wall's two ends (half turn, 11.25° apart). */
const AXES: Coord[] = Array.from({ length: 16 }, (_, k) => [Math.cos((k * Math.PI) / 16), Math.sin((k * Math.PI) / 16)])

/** The terrain grid of a map image. */
export function rasterTerrain(image: MapImage, opts: RasterOptions): { grid: TerrainGrid } {
  const { width, height, rgba, toMap } = image
  const n = width * height
  const pxMm = Math.sqrt(Math.abs(toMap[0] * toMap[3] - toMap[1] * toMap[2]))
  const mmPx = (mm: number) => mm / pxMm
  const classify = opts.classify ?? calibratePalette(image)

  // 1. Colours → classes.
  const cls = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const m = classify(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])
    cls[i] = m === 'black' ? BLACK : m === 'purple' ? PURPLE : m === 'contour' || m === 'unknown' ? OVERLAY : m
  }
  // 2. Speckle: a pixel unlike nearly all its neighbours takes theirs.
  majorityFilter(cls, width, height)
  opts.onStep?.('colours', cls)
  // Two-level structures: their white stripes are found before they're taken for anything else.
  const stripes = findDecks(cls, width, height, pxMm)
  // 3. Grey blends along black lines read as buildings or canopy: impassable areas must be wider.
  const impassableArea = mask(cls, (c) => c === Terrain.Impassable)
  const solidArea = opening(impassableArea, width, height, mmPx(AREA_MIN_MM) / 2)
  const dark = (i: number) => {
    const [r, g, b] = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]
    const hi = Math.max(r, g, b)
    return cls[i] === BLACK || (hi <= DARK_MAX && hi - Math.min(r, g, b) <= DARK_MAX_CHROMA)
  }
  // Magnetic north lines aren't on the ground. Black or blue, but printed under other colours
  // they take theirs: any thin line may be one.
  // Dark blends count as black: a wall's edges are part of it.
  const kind = Uint8Array.from(cls, (c, i) => (dark(i) ? BLACK : c))
  const north = findNorthLines(thinPixels(kind, width, height, mmPx(NORTH_LINE_MAX_MM)), kind, width, height, pxMm)
  for (let i = 0; i < n; i++) if ((impassableArea[i] && !solidArea[i]) || north[i]) cls[i] = OVERLAY
  // 4. Black lines by width: walls, crossable walls, or outlines and edges (ignored).
  // Measured on pixels at least ~60% covered by black, so blended edges count as much as the
  // line's true width (they'd read as building grey otherwise).
  const black = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (!north[i] && dark(i)) black[i] = 1
  const dashes = underpassDashes(black, image)
  const thick = opening(black, width, height, mmPx(opts.uncrossableWidthMm) / 2)
  const medium = opening(black, width, height, mmPx(opts.minWallWidthMm) / 2)
  const thin = new Uint8Array(n)
  const wall = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if (!black[i]) continue
    if (thick[i]) wall[i] = 1
    else if (medium[i]) thin[i] = 1
    else cls[i] = OVERLAY
  }
  // Small black drawings (point symbols, letters, where a cross's strokes meet) aren't walls.
  const touchesPurple = (pixels: number[]) =>
    pixels.some((p) => {
      const x = p % width
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const q = p + dy * width + dx
          if (x + dx >= 0 && x + dx < width && q >= 0 && q < n && cls[q] === PURPLE) return true
        }
      }
      return false
    })
  const small = (size: [number, number]) => Math.max(size[0], size[1]) * pxMm < SMALL_BLACK_MM
  /** Uncrossable pieces the overprint may have cut off a wall: walls if they're joined to one under it. */
  const stubs = new Uint8Array(n)
  forEachComponent(wall, width, height, (pixels, size) => {
    const drawing = small(size)
    if (drawing && touchesPurple(pixels)) for (const p of pixels) stubs[p] = 1
    for (const p of pixels) {
      if (!drawing) cls[p] = Terrain.Impassable | LINE_FLAG
      else thin[p] = 1
    }
  })
  forEachComponent(thin, width, height, (pixels, size) => {
    const drawing = small(size)
    for (const p of pixels) cls[p] = drawing ? OVERLAY : Terrain.ThinBarrier | LINE_FLAG
  })
  opts.onStep?.('black', cls)
  // 5. Purple: the course overprint is filled in; everything else is out of bounds.
  const purple = mask(cls, (c) => c === PURPLE)
  const { course, numbers } = opts.course ? courseMask(purple, black, image, opts.course) : { course: new Uint8Array(n), numbers: new Uint8Array(n) }
  const forbidden = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (purple[i] && !course[i]) forbidden[i] = 1
  // Hatching becomes an area: the holes it encloses are filled, and its ragged edges closed (not
  // across walls). A road between two hatched areas isn't enclosed, so it stays open. Course
  // overprint over hatching may complete an area, but never makes one.
  const r = mmPx(HATCH_CLOSE_MM)
  const lineWall = mask(cls, (c) => (c & LINE_FLAG) !== 0)
  const reach = dilateWithin(forbidden, invert(lineWall), width, height, r)
  for (let i = 0; i < n; i++) if (course[i]) reach[i] = 1
  const closedForbidden = erode(reach, width, height, r)
  // Under the course overprint (its line and white outlines) the area is completed across more.
  const nearCourse = dilate(course, width, height, mmPx(OUTLINE_MM))
  const rc = mmPx(HATCH_UNDER_COURSE_MM)
  const reachUnder = dilateWithin(forbidden, invert(lineWall), width, height, rc)
  for (let i = 0; i < n; i++) if (course[i]) reachUnder[i] = 1
  const closedUnder = erode(reachUnder, width, height, rc)
  for (let i = 0; i < n; i++) if (closedUnder[i] && nearCourse[i]) closedForbidden[i] = 1
  for (let i = 0; i < n; i++) if (lineWall[i]) closedForbidden[i] = 0
  for (let i = 0; i < n; i++) if (forbidden[i]) closedForbidden[i] = 1
  fillHatchHoles(closedForbidden, course, width, height, pxMm)
  for (let i = 0; i < n; i++) {
    if (course[i]) cls[i] = OVERLAY
    else if (closedForbidden[i]) cls[i] = Terrain.Impassable | LINE_FLAG
  }
  // The overprint's white outlines cover what's beneath too.
  for (let i = 0; i < n; i++) if (nearCourse[i] && cls[i] === Terrain.Forest) cls[i] = OVERLAY
  opts.onStep?.('purple', cls)
  // 6. Fill overlays from the nearest other pixel, then close walls the overprint cut.
  const overlay = mask(cls, (c) => c === OVERLAY)
  fillOverlays(cls, width)
  // Joined walls keep their kind: two crossable walls don't make an uncrossable one.
  const walls = mask(cls, (c) => (c & LINE_FLAG) !== 0)
  const uncrossable = mask(cls, (c) => c === (Terrain.Impassable | LINE_FLAG))
  const closedWalls = closing(walls, width, height, mmPx(WALL_CLOSE_MM))
  const closedUncrossable = closing(uncrossable, width, height, mmPx(WALL_CLOSE_MM))
  for (let i = 0; i < n; i++) {
    if (!overlay[i] || walls[i] || !closedWalls[i]) continue
    cls[i] = (closedUncrossable[i] ? Terrain.Impassable : Terrain.ThinBarrier) | LINE_FLAG
  }
  if (opts.course) joinWallsUnderCourse(cls, stubs, nearCourse, dilate(numbers, width, height, mmPx(NUMBER_HIDES_MM)), image, opts.course)

  opts.onStep?.('filled', cls)
  const deck = stripes && deckArea(stripes, black, nearCourse, width, height, pxMm)
  const { grid, lines } = resample(cls, deck, image, opts)
  if (grid.twoLevel) {
    tidyDecks(grid)
    markDeckSides(grid, lines)
  }
  grid.underpasses = findUnderpasses(dashes)
  return { grid }
}

/** Underpass dashes are at least this big (page mm); smaller dark specks are noise. */
const DASH_MIN_MM = 0.1
/** A dash's row neighbour is at most this far, centre to centre (page mm). */
const DASH_NEIGHBOUR_MM = 0.9

/**
 * Small dark blobs as underpass dashes (ISSprOM 512.2). Drawn 0.2 mm long and 0.25 mm wide
 * they're nearly square, so a dash runs towards its nearest neighbour, as dashes in a row do.
 */
function underpassDashes(dark: Uint8Array, image: MapImage): Dash[] {
  const { width, height, toMap } = image
  const pxMm = Math.sqrt(Math.abs(toMap[0] * toMap[3] - toMap[1] * toMap[2]))
  const blobs: { c: Coord; pixels: Coord[] }[] = []
  forEachComponent(dark, width, height, (pixels, size) => {
    const big = Math.max(size[0], size[1]) * pxMm
    if (big > UNDERPASS_DASH_MAX_MM + pxMm || big < DASH_MIN_MM) return
    const mm = pixels.map((p): Coord => {
      const x = (p % width) + 0.5
      const y = Math.floor(p / width) + 0.5
      return [toMap[0] * x + toMap[2] * y + toMap[4], toMap[1] * x + toMap[3] * y + toMap[5]]
    })
    const c: Coord = [mm.reduce((s, p) => s + p[0], 0) / mm.length, mm.reduce((s, p) => s + p[1], 0) / mm.length]
    blobs.push({ c, pixels: mm })
  })
  const buckets = new Map<string, number[]>()
  const key = (x: number, y: number) => `${Math.floor(x)},${Math.floor(y)}`
  blobs.forEach((b, i) => {
    const k = key(b.c[0], b.c[1])
    buckets.set(k, [...(buckets.get(k) ?? []), i])
  })
  const dashes: Dash[] = []
  blobs.forEach((b, i) => {
    let best = -1
    let bestD = DASH_NEIGHBOUR_MM
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const j of buckets.get(key(b.c[0] + dx, b.c[1] + dy)) ?? []) {
          const d = Math.hypot(blobs[j].c[0] - b.c[0], blobs[j].c[1] - b.c[1])
          if (j !== i && d < bestD) {
            best = j
            bestD = d
          }
        }
      }
    }
    if (best < 0) return
    const u: Coord = [(blobs[best].c[0] - b.c[0]) / bestD, (blobs[best].c[1] - b.c[1]) / bestD]
    let lo = 0
    let hi = 0
    for (const p of b.pixels) {
      const t = (p[0] - b.c[0]) * u[0] + (p[1] - b.c[1]) * u[1]
      lo = Math.min(lo, t)
      hi = Math.max(hi, t)
    }
    // Pixel centres: the blob reaches half a pixel further each way.
    lo -= pxMm / 2
    hi += pxMm / 2
    dashes.push({ a: [b.c[0] + lo * u[0], b.c[1] + lo * u[1]], b: [b.c[0] + hi * u[0], b.c[1] + hi * u[1]] })
  })
  return dashes
}

/** White stripes of a two-level structure's lower-level pattern (ISSprOM 512.3), in page mm. */
const STRIPE_WIDTH_MM = [0.1, 0.35]
const STRIPE_LENGTH_MM = [0.6, 4]
/** Stripes this much longer than wide at least. */
const STRIPE_ELONGATION = 2.5
/** Neighbouring stripes are this far apart across (page mm). */
const STRIPE_SPACING_MM = [0.25, 1]
/** At least this share of what borders a stripe (black aside) is paving or open land. */
const STRIPE_GROUND_SHARE = 0.7
/** A structure has at least this many stripes. */
const STRIPE_MIN_COUNT = 2

/** Background regions a blob of pixels encloses. */
function countHoles(pixels: number[], width: number): number {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of pixels) {
    const x = p % width
    const y = (p - x) / width
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  // Local mask with a one-pixel margin, so the outside is one connected region.
  const w = x1 - x0 + 3
  const h = y1 - y0 + 3
  const ink = new Uint8Array(w * h)
  for (const p of pixels) {
    const x = p % width
    ink[((p - x) / width - y0 + 1) * w + (x - x0 + 1)] = 1
  }
  const seen = new Uint8Array(w * h)
  let regions = 0
  for (let s = 0; s < ink.length; s++) {
    if (ink[s] || seen[s]) continue
    regions++
    const stack = [s]
    seen[s] = 1
    while (stack.length) {
      const c = stack.pop()!
      const x = c % w
      for (const n of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) {
        if (n >= 0 && n < ink.length && !ink[n] && !seen[n]) {
          seen[n] = 1
          stack.push(n)
        }
      }
    }
  }
  return regions - 1
}

/** A thin, straight-ish blob of pixels. */
interface Piece {
  pixels: number[]
  /** Centre and unit direction along it (pixels). */
  x: number
  y: number
  ux: number
  uy: number
  /** Extent along it and mean width across (pixels). */
  length: number
  thickness: number
}

function measurePiece(pixels: number[], width: number): Piece {
  let x = 0
  let y = 0
  for (const p of pixels) {
    x += p % width
    y += Math.floor(p / width)
  }
  x /= pixels.length
  y /= pixels.length
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (const p of pixels) {
    const dx = (p % width) - x
    const dy = Math.floor(p / width) - y
    sxx += dx * dx
    syy += dy * dy
    sxy += dx * dy
  }
  const t = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const ux = Math.cos(t)
  const uy = Math.sin(t)
  let lo = Infinity
  let hi = -Infinity
  for (const p of pixels) {
    const v = ((p % width) - x) * ux + (Math.floor(p / width) - y) * uy
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  const length = hi - lo + 1
  return { pixels, x, y, ux, uy, length, thickness: pixels.length / length }
}

/** Pieces of one pattern are at most this far from parallel (degrees). */
const PATTERN_ANGLE_DEG = 10

/**
 * Pieces side by side in a pattern (stripes, hatching): parallel, overlapping along their
 * length, `spacing` apart across (pixels). Returns the size of each piece's group.
 */
function parallelGroupSizes(pieces: Piece[], spacing: [number, number]): number[] {
  const parent = pieces.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const bucket = Math.max(spacing[1], ...pieces.map((p) => p.length), 1)
  const buckets = new Map<string, number[]>()
  pieces.forEach((st, i) => {
    const key = `${Math.floor(st.x / bucket)},${Math.floor(st.y / bucket)}`
    buckets.set(key, [...(buckets.get(key) ?? []), i])
  })
  const cosMax = Math.cos((PATTERN_ANGLE_DEG * Math.PI) / 180)
  pieces.forEach((a, i) => {
    const bx = Math.floor(a.x / bucket)
    const by = Math.floor(a.y / bucket)
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const j of buckets.get(`${bx + dx},${by + dy}`) ?? []) {
          if (j <= i) continue
          const b = pieces[j]
          if (Math.abs(a.ux * b.ux + a.uy * b.uy) < cosMax) continue
          const ox = b.x - a.x
          const oy = b.y - a.y
          const across = Math.abs(ox * a.uy - oy * a.ux)
          const along = Math.abs(ox * a.ux + oy * a.uy)
          if (across < spacing[0] || across > spacing[1] || along > (a.length + b.length) / 2) continue
          parent[find(i)] = find(j)
        }
      }
    }
  })
  const count = new Map<number, number>()
  pieces.forEach((_, i) => count.set(find(i), (count.get(find(i)) ?? 0) + 1))
  return pieces.map((_, i) => count.get(find(i))!)
}

/**
 * Two-level structures' stripes as an image mask: groups of short, thin, parallel white stripes
 * side by side (see `deckArea`). The stripes themselves become overlay, filled in from the
 * paving between them.
 */
function findDecks(cls: Uint8Array, width: number, height: number, pxMm: number): Uint8Array | null {
  const mmPx = (mm: number) => mm / pxMm
  const white = new Uint8Array(cls.length)
  for (let i = 0; i < cls.length; i++) if (cls[i] === Terrain.Forest) white[i] = 1
  /** Stripes lie on paving or open land (black aside), not between green, purple or contour lines or in dot screens. */
  const onGround = (pixels: number[]) => {
    const own = new Set(pixels)
    let ground = 0
    let total = 0
    for (const p of pixels) {
      const x = p % width
      for (const n of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
        if (n < 0 || n >= cls.length || own.has(n) || cls[n] === BLACK) continue
        total++
        if (cls[n] === Terrain.Paved || cls[n] === Terrain.Open) ground++
      }
    }
    return total > 0 && ground >= STRIPE_GROUND_SHARE * total
  }
  const stripes: Piece[] = []
  forEachComponent(white, width, height, (pixels, size) => {
    if (Math.max(size[0], size[1]) > mmPx(STRIPE_LENGTH_MM[1]) || pixels.length < 4) return
    const piece = measurePiece(pixels, width)
    if (piece.length < mmPx(STRIPE_LENGTH_MM[0]) || piece.length < STRIPE_ELONGATION * piece.thickness) return
    if (piece.thickness < mmPx(STRIPE_WIDTH_MM[0]) || piece.thickness > mmPx(STRIPE_WIDTH_MM[1])) return
    if (!onGround(pixels)) return
    stripes.push(piece)
  })
  const groupSize = parallelGroupSizes(stripes, [mmPx(STRIPE_SPACING_MM[0]), mmPx(STRIPE_SPACING_MM[1])])
  const grouped = new Uint8Array(cls.length)
  let any = false
  stripes.forEach((st, i) => {
    if (groupSize[i] < STRIPE_MIN_COUNT) return
    any = true
    for (const p of st.pixels) {
      grouped[p] = 1
      cls[p] = OVERLAY
    }
  })
  return any ? grouped : null
}

/** The course overprint may hide a deck's stripes this far from the ones in view (page mm). */
const DECK_HIDDEN_MM = 1

/**
 * A deck's area: its stripes closed across the gaps between them, and across the course
 * overprint that hides some of them (near those in view). Black isn't deck.
 */
function deckArea(stripes: Uint8Array, dark: Uint8Array, overprint: Uint8Array, width: number, height: number, pxMm: number) {
  const r = STRIPE_SPACING_MM[1] / pxMm / 2
  const reach = dilate(stripes, width, height, r)
  const near = dilate(stripes, width, height, DECK_HIDDEN_MM / pxMm)
  for (let i = 0; i < reach.length; i++) if (overprint[i] && near[i]) reach[i] = 1
  const deck = erode(reach, width, height, r)
  for (let i = 0; i < deck.length; i++) if (dark[i]) deck[i] = 0
  return deck
}

/** Holes in a deck up to this many cells are deck; pieces of deck smaller than this aren't. */
const DECK_SPECK_CELLS = 24

/** Fills small holes in decks (where overprint or a speck broke them) and drops specks of deck. */
function tidyDecks(grid: TerrainGrid) {
  const { width, height, cells } = grid
  const deck = grid.twoLevel!
  const isWall = (c: number) => cells[c] === Terrain.Impassable || cells[c] === Terrain.ThinBarrier
  const holes = new Uint8Array(deck.length)
  for (let i = 0; i < deck.length; i++) if (!deck[i] && !isWall(i)) holes[i] = 1
  forEachComponent(holes, width, height, (pixels) => {
    if (pixels.length > DECK_SPECK_CELLS) return
    // A hole: every cell around it is deck or wall.
    const own = new Set(pixels)
    for (const p of pixels) {
      const x = p % width
      for (const q of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
        if (q < 0 || q >= deck.length || own.has(q)) continue
        if (!deck[q] && !isWall(q)) return
      }
    }
    for (const p of pixels) deck[p] = 1
  })
  forEachComponent(deck, width, height, (pixels) => {
    if (pixels.length < DECK_SPECK_CELLS) for (const p of pixels) deck[p] = 0
  })
}

const mask = (cls: Uint8Array, test: (c: number) => boolean) => {
  const m = new Uint8Array(cls.length)
  for (let i = 0; i < cls.length; i++) if (test(cls[i])) m[i] = 1
  return m
}

/**
 * Pixels of thin lines, in any colour but the course's: in at least one direction (across, down
 * or diagonally) their run of one class is at most `maxRun` pixels.
 */
function thinPixels(cls: Uint8Array, width: number, height: number, maxRun: number): Uint8Array {
  const n = cls.length
  const out = new Uint8Array(n)
  const count = new Uint16Array(n)
  const run = new Uint16Array(n)
  for (const [dx, dy] of [[-1, 0], [0, -1], [-1, -1], [1, -1]]) {
    const d = dy * width + dx
    const same = (i: number, x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height && cls[i + d] === cls[i]
    // Forward: position within the run; backward: the run's length, for all of it.
    for (let i = 0; i < n; i++) {
      const x = i % width
      const y = (i - x) / width
      count[i] = same(i, x + dx, y + dy) ? count[i + d] + 1 : 1
    }
    for (let i = n - 1; i >= 0; i--) {
      const x = i % width
      const y = (i - x) / width
      const next = i - d
      const nx = x - dx
      const ny = y - dy
      run[i] = nx >= 0 && nx < width && ny >= 0 && ny < height && cls[next] === cls[i] ? run[next] : count[i]
      if (run[i] <= maxRun && cls[i] !== PURPLE) out[i] = 1
    }
  }
  return out
}

/**
 * Magnetic north lines among `thin` pixels: a set of long straight lines at one
 * angle, exactly evenly spaced. Returns their pixels where they stand alone (`cls` beside them
 * differs); empty when there's no such set.
 */
function findNorthLines(thin: Uint8Array, cls: Uint8Array, width: number, height: number, pxMm: number): Uint8Array {
  const out = new Uint8Array(thin.length)
  // Votes are counted on coarser cells: a line is then about one cell wide.
  const b = Math.max(1, Math.round(NORTH_CELL_MM / pxMm))
  const cw = Math.ceil(width / b)
  const seen = new Uint8Array(cw * Math.ceil(height / b))
  const xs: number[] = []
  const ys: number[] = []
  for (let i = 0; i < thin.length; i++) {
    if (!thin[i]) continue
    const x = i % width
    const c = Math.floor((i - x) / width / b) * cw + Math.floor(x / b)
    if (seen[c]) continue
    seen[c] = 1
    xs.push(c % cw)
    ys.push(Math.floor(c / cw))
  }
  const cellMm = b * pxMm
  const diag = Math.ceil(Math.hypot(cw, seen.length / cw))
  /** Votes for lines at angle `a` (radians), per offset bin of `bin` cells. */
  const votes = (a: number, bin: number) => {
    const acc = new Uint32Array(Math.ceil((2 * diag) / bin) + 1)
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    for (let k = 0; k < xs.length; k++) acc[Math.floor((xs[k] * cos + ys[k] * sin + diag) / bin)]++
    return acc
  }
  const long = NORTH_LINE_MIN_MM / cellMm
  /** Votes around bin `r` (from `near` bins away): everything else that happens to lie in line. */
  const background = (acc: Uint32Array, r: number, near: number) => {
    let sum = 0
    let count = 0
    for (let q = r - 4 * near; q <= r + 4 * near; q++) {
      if (Math.abs(q - r) < near || q < 0 || q >= acc.length) continue
      sum += acc[q]
      count++
    }
    return count ? sum / count : 0
  }
  // Coarse: the angle whose long lines form the largest evenly spaced set.
  let best = { a: 0, score: 0 }
  for (let deg = 0; deg < 180; deg += 0.5) {
    const a = (deg * Math.PI) / 180
    const acc = votes(a, 4)
    const strength = (r: number) => acc[r] - background(acc, r, 2)
    const peaks = localPeaks(acc.length, strength, long, 2)
    const score = evenlySpaced(peaks, strength, NORTH_SPACING_MIN_MM / cellMm / 4, 1).score
    if (score > best.score) best = { a, score }
  }
  if (!best.score) return out
  // Fine: the angle where the lines are sharpest.
  let fine = { a: best.a, score: -1, acc: new Uint32Array(0) }
  for (let d = -0.6; d <= 0.6; d += 0.02) {
    const a = best.a + (d * Math.PI) / 180
    const acc = votes(a, 1)
    let score = 0
    for (const v of acc) score += v * v
    if (score > fine.score) fine = { a, score, acc }
  }
  // Lines: local peaks, with the bins either side (a line may straddle two).
  const support = (r: number) => (fine.acc[r - 1] ?? 0) + fine.acc[r] + (fine.acc[r + 1] ?? 0) - 3 * background(fine.acc, r, 3)
  const peaks = localPeaks(fine.acc.length, support, NORTH_LINE_PART_MM / cellMm, 3)
  const strong = peaks.filter((r) => support(r) >= long)
  const set = evenlySpaced(strong, support, NORTH_SPACING_MIN_MM / cellMm, NORTH_SPACING_TOLERANCE_MM / cellMm + 1)
  if (!set.score) return out
  // Shorter or broken lines on the same spacing count too.
  const lines = peaks.filter(set.onGrid)
  // Pixels: thin ones within half a line width of each line (its offset measured on its pixels)
  // where it stands alone: what it crosses or runs along (its colour carrying on just past the
  // line, on either side) is kept.
  const cos = Math.cos(fine.a)
  const sin = Math.sin(fine.a)
  const half = Math.max(1, NORTH_LINE_MAX_MM / pxMm / 2)
  const reach = Math.round(NORTH_LINE_WIDTH_MM / pxMm / 2 + 1.5)
  const alone: number[] = []
  for (const r of lines) {
    // Cell offset → pixel offset (cell centres), then the mean of nearby thin pixels.
    const guess = (r + 0.5 - diag) * b + ((b - 1) / 2) * (cos + sin)
    let sum = 0
    const near: number[] = []
    for (let i = 0; i < thin.length; i++) {
      if (!thin[i]) continue
      const x = i % width
      const d = x * cos + ((i - x) / width) * sin - guess
      if (Math.abs(d) > b + 1) continue
      near.push(i)
      sum += d
    }
    const centre = guess + sum / near.length
    for (const i of near) {
      const x = i % width
      const y = (i - x) / width
      const d = x * cos + y * sin - centre
      if (Math.abs(d) > half) continue
      const beside = (side: number) => {
        const bx = Math.round(x + (side - d) * cos)
        const by = Math.round(y + (side - d) * sin)
        return bx >= 0 && by >= 0 && bx < width && by < height && cls[by * width + bx] === cls[i]
      }
      if (!beside(reach) && !beside(-reach)) alone.push(i)
    }
  }
  // The lines' own colours (printed under others they take theirs): a wall lying over a line
  // stands alone too, but it's in its own colour.
  if (!alone.length) return out
  const share = new Map<number, number>()
  for (const i of alone) share.set(cls[i], (share.get(cls[i]) ?? 0) + 1)
  // Black prints over everything: black lines are black throughout, or black is a wall's.
  const main = [...share].reduce((a, c) => (c[1] > a[1] ? c : a))[0]
  const own = (c: number) => share.get(c)! >= NORTH_COLOUR_SHARE * alone.length && (c !== BLACK || main === BLACK)
  for (const i of alone) if (own(cls[i])) out[i] = 1
  return out
}

/** Indices whose `value` is at least `min` and the greatest within `radius`. */
function localPeaks(length: number, value: (r: number) => number, min: number, radius: number): number[] {
  const peaks: number[] = []
  for (let r = 0; r < length; r++) {
    const v = value(r)
    if (v < min) continue
    let top = true
    for (let q = Math.max(0, r - radius); q <= Math.min(length - 1, r + radius) && top; q++) {
      const w = value(q)
      if (w > v || (w === v && q < r)) top = false
    }
    if (top) peaks.push(r)
  }
  return peaks
}

/**
 * The strongest evenly spaced set (of at least `NORTH_LINES_MIN`) among sorted offsets: spacing
 * from a pair of them (at least `minSpacing` apart), refined over the set, with most places on it
 * between its ends taken. Empty: score 0.
 */
function evenlySpaced(offsets: number[], strength: (r: number) => number, minSpacing: number, tolerance: number) {
  let best = { score: 0, spacing: 0, onGrid: (_r: number) => false }
  for (let i = 0; i < offsets.length; i++) {
    for (let j = i + 1; j < offsets.length; j++) {
      const gap = offsets[j] - offsets[i]
      if (gap < minSpacing) continue
      const grid = (r0: number, s: number) => (r: number) => Math.abs((r - r0) / s - Math.round((r - r0) / s)) * s <= tolerance
      const first = offsets.filter(grid(offsets[i], gap))
      // Refine: the spacing that fits the set's ends best.
      const span = first.at(-1)! - first[0]
      const spacing = span / Math.round(span / gap)
      const onGrid = grid(first[0], spacing)
      const members = offsets.filter(onGrid)
      const places = Math.round((members.at(-1)! - members[0]) / spacing) + 1
      if (members.length / places < NORTH_GRID_FILL) continue
      const score = members.reduce((sum, r) => sum + strength(r), 0)
      if (members.length >= NORTH_LINES_MIN && score > best.score) best = { score, spacing, onGrid }
    }
  }
  return best
}

function majorityFilter(cls: Uint8Array, width: number, height: number) {
  const src = cls.slice()
  const counts = new Map<number, number>()
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      let same = 0
      counts.clear()
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const c = src[i + dy * width + dx]
          if (c === src[i]) same++
          counts.set(c, (counts.get(c) ?? 0) + 1)
        }
      }
      if (same >= 2) continue
      let best = src[i]
      let bestN = 0
      for (const [c, k] of counts) if (k > bestN) [best, bestN] = [c, k]
      cls[i] = best
    }
  }
}

/** Distance (pixels, chamfer 1/√2) from every pixel to the nearest set pixel of `m`. */
function distanceTo(m: Uint8Array, width: number, height: number): Float32Array {
  const d = new Float32Array(m.length)
  for (let i = 0; i < m.length; i++) d[i] = m[i] ? 0 : 1e9
  const D = Math.SQRT2
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      let v = d[i]
      if (!v) continue
      if (x > 0) v = Math.min(v, d[i - 1] + 1)
      if (y > 0) {
        v = Math.min(v, d[i - width] + 1)
        if (x > 0) v = Math.min(v, d[i - width - 1] + D)
        if (x < width - 1) v = Math.min(v, d[i - width + 1] + D)
      }
      d[i] = v
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x
      let v = d[i]
      if (!v) continue
      if (x < width - 1) v = Math.min(v, d[i + 1] + 1)
      if (y < height - 1) {
        v = Math.min(v, d[i + width] + 1)
        if (x < width - 1) v = Math.min(v, d[i + width + 1] + D)
        if (x > 0) v = Math.min(v, d[i + width - 1] + D)
      }
      d[i] = v
    }
  }
  return d
}

const invert = (m: Uint8Array) => m.map((v) => (v ? 0 : 1))
const threshold = (d: Float32Array, test: (v: number) => boolean) => {
  const m = new Uint8Array(d.length)
  for (let i = 0; i < d.length; i++) if (test(d[i])) m[i] = 1
  return m
}
const dilate = (m: Uint8Array, w: number, h: number, r: number) => threshold(distanceTo(m, w, h), (v) => v <= r)
const erode = (m: Uint8Array, w: number, h: number, r: number) => threshold(distanceTo(invert(m), w, h), (v) => v > r)
/** Parts of `m` at least 2r wide. */
/**
 * Fills small holes mostly bordered by the out-of-bounds mask (the course overprint, which may
 * cross them, neither borders nor fills them).
 */
function fillHatchHoles(forbidden: Uint8Array, course: Uint8Array, width: number, height: number, pxMm: number) {
  const holes = new Uint8Array(forbidden.length)
  for (let i = 0; i < holes.length; i++) if (!forbidden[i] && !course[i]) holes[i] = 1
  const maxPixels = HATCH_HOLE_MAX_MM2 / pxMm / pxMm
  forEachComponent(holes, width, height, (pixels) => {
    if (pixels.length > maxPixels) return
    const own = new Set(pixels)
    let border = 0
    let total = 0
    for (const p of pixels) {
      const x = p % width
      for (const q of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
        if (q < 0 || q >= holes.length || own.has(q) || course[q]) continue
        total++
        if (forbidden[q]) border++
      }
    }
    if (total && border >= HATCH_HOLE_BORDER * total) for (const p of pixels) forbidden[p] = 1
  })
}

/**
 * Pixels within `r` of the mask, measured along paths through `allowed` pixels only (chamfer
 * distances, 3–4 weights).
 */
function dilateWithin(m: Uint8Array, allowed: Uint8Array, width: number, height: number, r: number): Uint8Array {
  const out = new Uint8Array(m.length)
  const limit = Math.floor(r * 3)
  const dist = new Map<number, number>()
  const buckets: number[][] = Array.from({ length: limit + 1 }, () => [])
  for (let i = 0; i < m.length; i++) {
    if (!m[i]) continue
    out[i] = 1
    dist.set(i, 0)
    buckets[0].push(i)
  }
  for (let d = 0; d <= limit; d++) {
    for (const p of buckets[d]) {
      if (dist.get(p)! < d) continue
      const x = p % width
      const y = (p - x) / width
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const q = ny * width + nx
          const nd = d + (dx && dy ? 4 : 3)
          if (!allowed[q] || nd > limit || (dist.get(q) ?? Infinity) <= nd) continue
          dist.set(q, nd)
          out[q] = 1
          buckets[nd].push(q)
        }
      }
    }
  }
  return out
}
const opening = (m: Uint8Array, w: number, h: number, r: number) => (r < 0.5 ? m.slice() : dilate(erode(m, w, h, r), w, h, r))
/** `m` with gaps up to 2r closed. */
const closing = (m: Uint8Array, w: number, h: number, r: number) => (r < 0.5 ? m.slice() : erode(dilate(m, w, h, r), w, h, r))

/** Purple pixels that are course overprint: circles, start, finish, leg lines and control numbers. */
function courseMask(purple: Uint8Array, dark: Uint8Array, image: MapImage, course: CourseShape): { course: Uint8Array; numbers: Uint8Array } {
  const { width, height, toMap } = image
  const pxMm = Math.sqrt(Math.abs(toMap[0] * toMap[3] - toMap[1] * toMap[2]))
  const out = new Uint8Array(purple.length)
  const at = (i: number): Coord => {
    const x = (i % width) + 0.5
    const y = Math.floor(i / width) + 0.5
    return [toMap[0] * x + toMap[2] * y + toMap[4], toMap[1] * x + toMap[3] * y + toMap[5]]
  }
  const { controls, radius, startRadius, finishRadius } = course
  const tol = COURSE_TOLERANCE_MM
  const last = controls.length - 1
  const onCourse = (p: Coord) =>
    controls.some((c, k) => {
      const d = Math.hypot(p[0] - c[0], p[1] - c[1])
      if (k === 0) return d <= startRadius + tol
      if (k === last) return d <= finishRadius + tol
      return Math.abs(d - radius) <= tol
    }) || controls.slice(1).some((c, k) => segmentDistance(p, controls[k], c) <= tol)
  // A wall beneath a wide purple line shows through in specks; they don't make it thinner.
  const solid = closing(purple, width, height, PURPLE_SPECK_MM / pxMm)
  for (let i = 0; i < solid.length; i++) if (!purple[i] && !dark[i]) solid[i] = 0
  const wide = opening(solid, width, height, COURSE_LINE_MAX_MM / pxMm / 2 + EDGE_BLEND_PX)
  for (let i = 0; i < purple.length; i++) if (purple[i] && !wide[i] && onCourse(at(i))) out[i] = 1
  // Control numbers: small, thin purple shapes near a control.
  const rest = purple.map((v, i) => (v && !out[i] ? 1 : 0))
  // Stroke widths on purple with black specks bridged (a wall showing through a wide line).
  const depth = distanceTo(invert(rest.map((v, i) => (v || (solid[i] && !out[i]) ? 1 : 0))), width, height)
  const candidates: Piece[] = []
  forEachComponent(rest, width, height, (pixels, size) => {
    if (Math.max(size[0], size[1]) * pxMm > NUMBER_SIZE_ROOM * (course.numberHeight ?? NUMBER_HEIGHT_MM)) return
    if (pixels.some((p) => depth[p] * 2 * pxMm > NUMBER_MAX_STROKE_MM)) return
    const centre = at(pixels[Math.floor(pixels.length / 2)])
    if (!controls.some((c) => Math.hypot(centre[0] - c[0], centre[1] - c[1]) <= NUMBER_MAX_DISTANCE_MM)) return
    // Digits enclose at most two holes (8); a patch of cross-hatching encloses many.
    if (countHoles(pixels, width) > 2) return
    candidates.push(measurePiece(pixels, width))
  })
  // Out-of-bounds hatching cut into pieces looks like digits, but comes in evenly spaced rows.
  const groupSize = parallelGroupSizes(candidates, [HATCH_SPACING_MM[0] / pxMm, HATCH_SPACING_MM[1] / pxMm])
  const numbers = new Uint8Array(purple.length)
  candidates.forEach((c, i) => {
    if (groupSize[i] >= HATCH_MIN_LINES) return
    for (const p of c.pixels) out[p] = numbers[p] = 1
  })
  return { course: out, numbers }
}

/**
 * Where a course line or circle crosses a wall, the wall continues on both sides of it: a
 * covered pixel with wall pixels close on both sides, across the line (radially for circles),
 * becomes wall. A line running along a narrow passage has its walls beside it, not across, so
 * the passage stays open.
 */
function joinWallsUnderCourse(
  cls: Uint8Array,
  stubs: Uint8Array,
  covered: Uint8Array,
  nearNumbers: Uint8Array,
  image: MapImage,
  course: CourseShape,
) {
  const { width, height, toMap } = image
  const pxMm = Math.sqrt(Math.abs(toMap[0] * toMap[3] - toMap[1] * toMap[2]))
  // Pieces of walls: specks (a wall's edge showing through the overprint) point nowhere.
  const walls = new Uint8Array(cls.length)
  forEachComponent(
    cls.map((c) => c & LINE_FLAG),
    width,
    height,
    (pixels, size) => {
      if (Math.max(size[0], size[1]) * pxMm >= COURSE_WALL_PIECE_MM) for (const p of pixels) walls[p] = 1
    },
  )
  // Stubs: short ends of walls past the overprint, taken for point symbols. Joined to a wall
  // (never just to each other) they're walls again.
  const stubOf = new Int32Array(cls.length).fill(-1)
  const stubPixels: number[][] = []
  forEachComponent(
    stubs.map((v, i) => (v && !(cls[i] & LINE_FLAG) ? 1 : 0)),
    width,
    height,
    (pixels, size) => {
      if (Math.max(size[0], size[1]) * pxMm < COURSE_WALL_PIECE_MM) return
      for (const p of pixels) stubOf[p] = stubPixels.length
      stubPixels.push(pixels)
    },
  )
  /** First only uncrossable walls are joined, looking past crossable ones (an area's edge beside a wall). */
  let uncrossableOnly = true
  const solid = (p: number) =>
    stubOf[p] >= 0 || (walls[p] === 1 && (!uncrossableOnly || (cls[p] & ~LINE_FLAG) === Terrain.Impassable))
  const used = new Set<number>()
  const reach = COURSE_WALL_REACH_MM / pxMm
  const numberReach = (NUMBER_SIZE_ROOM * (course.numberHeight ?? NUMBER_HEIGHT_MM)) / pxMm
  /**
   * The first wall pixel within reach in a direction, or -1. With `under`, the way may run up to
   * `far` beneath that mask but only `reach` outside it.
   */
  const wallAlong = (x: number, y: number, dx: number, dy: number, far = reach, under?: Uint8Array) => {
    let outside = 0
    for (let t = 1; t <= far; t += 0.5) {
      const px = Math.floor(x + dx * t)
      const py = Math.floor(y + dy * t)
      if (px < 0 || py < 0 || px >= width || py >= height) return -1
      if (solid(py * width + px)) return py * width + px
      if (under && !under[py * width + px] && (outside += 0.5) > reach) return -1
    }
    return -1
  }
  const near = Math.ceil(WALL_DIRECTION_MM / pxMm)
  /** The wall near `p`: its centre and direction (from its pixels within `near`). */
  const wallAt = (p: number) => {
    const px = p % width
    const py = (p - px) / width
    let sx = 0
    let sy = 0
    const own: Coord[] = []
    for (let dy = -near; dy <= near; dy++) {
      for (let dx = -near; dx <= near; dx++) {
        const x = px + dx
        const y = py + dy
        if (x < 0 || y < 0 || x >= width || y >= height || !solid(y * width + x)) continue
        own.push([x, y])
        sx += x
        sy += y
      }
    }
    const mx = sx / own.length
    const my = sy / own.length
    let sxx = 0
    let syy = 0
    let sxy = 0
    for (const [x, y] of own) {
      sxx += (x - mx) ** 2
      syy += (y - my) ** 2
      sxy += (x - mx) * (y - my)
    }
    return { mx, my, t: 0.5 * Math.atan2(2 * sxy, sxx - syy) }
  }
  /** Whether pixel `q` lies on the line of wall `a` (one wall cut by the course, not two). */
  const inLine = (a: ReturnType<typeof wallAt>, q: number) => {
    const qx = q % width
    const qy = (q - qx) / width
    const off = Math.abs((qx - a.mx) * Math.sin(a.t) - (qy - a.my) * Math.cos(a.t))
    return off <= WALL_IN_LINE_MM / pxMm + WALL_IN_LINE_SLOPE * Math.hypot(qx - a.mx, qy - a.my)
  }
  /** Whether (x, y) lies on the join between two walls' centres: the hidden wall is a line, not a band. */
  const onJoin = (x: number, y: number, a: ReturnType<typeof wallAt>, b: ReturnType<typeof wallAt>) => {
    const l = Math.hypot(b.mx - a.mx, b.my - a.my) || 1
    return Math.abs((x - a.mx) * (b.my - a.my) - (y - a.my) * (b.mx - a.mx)) / l <= WALL_IN_LINE_MM / pxMm
  }
  // Where the overprint covers a wall (course lines at any angle, circles, the start and finish,
  // numbers) its two visible ends are joined, along any axis, as long as all of the gap is hidden.
  const hidden = covered.slice()
  for (let i = 0; i < hidden.length; i++) if (nearNumbers[i]) hidden[i] = 1
  const far = Math.max(numberReach, COURSE_WALL_HIDDEN_MM / pxMm)
  for (const pass of [true, false]) {
    uncrossableOnly = pass
    for (let i = 0; i < cls.length; i++) {
      // Already a wall, or impassable (a building under the line): joining could only weaken it.
      if (!hidden[i] || cls[i] & LINE_FLAG || cls[i] === Terrain.Impassable) continue
      const x = (i % width) + 0.5
      const y = Math.floor(i / width) + 0.5
      for (const [ux, uy] of AXES) {
        const one = wallAlong(x, y, ux, uy, far, hidden)
        const other = one < 0 ? -1 : wallAlong(x, y, -ux, -uy, far, hidden)
        if (other < 0 || (stubOf[one] >= 0 && stubOf[other] >= 0)) continue
        const [a, b] = [wallAt(one), wallAt(other)]
        if (!inLine(a, other) || !inLine(b, one) || !onJoin(x, y, a, b)) continue
        // The weaker of the two: a wall that meets a fence under the line is crossable there.
        const kind = (p: number) => (stubOf[p] >= 0 ? Terrain.Impassable : cls[p] & ~LINE_FLAG)
        cls[i] = (kind(one) === Terrain.Impassable && kind(other) === Terrain.Impassable ? Terrain.Impassable : Terrain.ThinBarrier) | LINE_FLAG
        for (const p of [one, other]) if (stubOf[p] >= 0) used.add(stubOf[p])
        break
      }
    }
  }
  for (const k of used) for (const p of stubPixels[k]) cls[p] = Terrain.Impassable | LINE_FLAG
}

function segmentDistance(p: Coord, a: Coord, b: Coord): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/**
 * Overlay pixels take the class of the nearest ground or area pixel (breadth first). Wall lines
 * don't spread into what the overlay covered (they'd swell into control circles); walls the
 * overprint cut are closed again afterwards. Overlay shut in by walls takes the wall.
 */
function fillOverlays(cls: Uint8Array, width: number) {
  const spread = (isSource: (c: number) => boolean) => {
    let frontier: number[] = []
    for (let i = 0; i < cls.length; i++) if (cls[i] !== OVERLAY && isSource(cls[i])) frontier.push(i)
    while (frontier.length) {
      const next: number[] = []
      for (const i of frontier) {
        const x = i % width
        for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
          if (j >= 0 && j < cls.length && cls[j] === OVERLAY) {
            cls[j] = cls[i] & ~LINE_FLAG
            next.push(j)
          }
        }
      }
      frontier = next
    }
  }
  spread((c) => !(c & LINE_FLAG))
  spread(() => true)
  for (let i = 0; i < cls.length; i++) if (cls[i] === OVERLAY) cls[i] = Terrain.Forest
}

/**
 * The pixel classes as a terrain grid. A cell is wall when at least half of its pixels are
 * (uncrossable when most of those are); otherwise it takes its most common other class. Lines
 * at least two pixels wide stay continuous; walls don't grow into the cells beside them. Cells
 * smaller than a pixel take the pixel at their centre.
 */
function resample(cls: Uint8Array, deck: Uint8Array | null, image: MapImage, opts: RasterOptions) {
  const grid = createGrid(opts.extentMm, opts.pxPerMm, Terrain.Forest)
  /** Cells of wall lines, as opposed to filled areas. */
  const lines = new Uint8Array(grid.cells.length)
  const { width, height, toMap } = image
  const [a, b, c, d, e, f] = toMap
  const det = a * d - b * c
  /** Map mm → image pixel coordinates (continuous). */
  const toPixel = (mx: number, my: number): [number, number] => [
    (d * (mx - e) - c * (my - f)) / det,
    (-b * (mx - e) + a * (my - f)) / det,
  ]
  const counts = new Uint16Array(Terrain.Impassable + 1)
  const cellMm = 1 / grid.pxPerMm
  if (deck) grid.twoLevel = new Uint8Array(grid.cells.length)
  for (let gy = 0; gy < grid.height; gy++) {
    for (let gx = 0; gx < grid.width; gx++) {
      const mx0 = grid.left + gx * cellMm
      const my1 = grid.top - gy * cellMm
      // Pixels whose centres fall in this cell.
      const corners = [toPixel(mx0, my1), toPixel(mx0 + cellMm, my1), toPixel(mx0, my1 - cellMm), toPixel(mx0 + cellMm, my1 - cellMm)]
      const px0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[0]))))
      const px1 = Math.min(width - 1, Math.ceil(Math.max(...corners.map((p) => p[0]))))
      const py0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[1]))))
      const py1 = Math.min(height - 1, Math.ceil(Math.max(...corners.map((p) => p[1]))))
      counts.fill(0)
      let total = 0
      let line = 0
      let uncrossable = 0
      let decked = 0
      for (let py = py0; py <= py1; py++) {
        for (let px = px0; px <= px1; px++) {
          const x = px + 0.5
          const y = py + 0.5
          const mx = a * x + c * y + e
          const my = b * x + d * y + f
          if (mx < mx0 || mx >= mx0 + cellMm || my > my1 || my <= my1 - cellMm) continue
          const v = cls[py * width + px]
          total++
          if (deck?.[py * width + px]) decked++
          if (v & LINE_FLAG) {
            line++
            if ((v & ~LINE_FLAG) === Terrain.Impassable) uncrossable++
          } else counts[v]++
        }
      }
      const g = gy * grid.width + gx
      if (!total) {
        const [px, py] = toPixel(mx0 + cellMm / 2, my1 - cellMm / 2).map(Math.floor)
        if (px < 0 || py < 0 || px >= width || py >= height) continue
        grid.cells[g] = cls[py * width + px] & ~LINE_FLAG
        if (cls[py * width + px] & LINE_FLAG) lines[g] = 1
        if (deck?.[py * width + px]) grid.twoLevel![g] = 1
        continue
      }
      if (deck && decked * 2 >= total) grid.twoLevel![g] = 1
      if (line * 2 >= total) {
        lines[g] = 1
        grid.cells[g] = uncrossable * 2 >= line ? Terrain.Impassable : Terrain.ThinBarrier
        continue
      }
      let best = 0
      for (let t = 1; t < counts.length; t++) if (counts[t] > counts[best]) best = t
      grid.cells[g] = best
    }
  }
  return { grid, lines }
}
