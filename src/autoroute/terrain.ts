import type { Lab65 } from 'culori/fn'
import { colourDistance, labOf } from '@/geo/colour'
import type { IofColourId } from '@/geo/iofColours'
import IOF_RGB from '@/geo/iofPalette.generated.json'

/**
 * Terrain classes of the routing grid. Stored as one byte per cell; higher numbers are not
 * "worse", see `TERRAIN_COST`.
 */
export const Terrain = {
  /** Nothing drawn here: off the map. */
  Outside: 0,
  Paved: 1,
  Open: 2,
  RoughOpen: 3,
  Forest: 4,
  Slow: 5,
  Walk: 6,
  Fight: 7,
  Canopy: 8,
  ShallowWater: 9,
  /** Passable wall, fence or other crossable line: costs extra to cross. */
  ThinBarrier: 10,
  Impassable: 11,
} as const
export type Terrain = (typeof Terrain)[keyof typeof Terrain]

export const TERRAIN_NAMES = Object.fromEntries(Object.entries(Terrain).map(([k, v]) => [v, k])) as Record<Terrain, string>

/** Running time per metre relative to paved ground (ISSprOM symbol numbers in brackets). */
export const TERRAIN_COST: Record<Terrain, number> = {
  [Terrain.Outside]: Infinity,
  [Terrain.Paved]: 1, // 501
  [Terrain.Open]: 1.05, // 401
  [Terrain.RoughOpen]: 1.15, // 403
  [Terrain.Forest]: 1.15, // 405
  [Terrain.Slow]: 1.5, // 406
  [Terrain.Walk]: 2.5, // 408
  [Terrain.Fight]: 5, // 410
  [Terrain.Canopy]: 1, // 522
  [Terrain.ShallowWater]: 3, // 302
  [Terrain.ThinBarrier]: 1, // crossing penalty added by the path finder
  [Terrain.Impassable]: Infinity, // 301, 411, 520, 521, 709
}

/** Extra cost (metres of paved running) for crossing a passable wall or fence. */
export const THIN_BARRIER_PENALTY_M = 3

/**
 * Restrictiveness: unpainted paper, passable ground by cost, crossable barriers, impassable.
 * Paper is lowest: whatever is drawn on it says more than it does.
 */
const rank = (t: Terrain) => (t === Terrain.Outside ? -1 : t === Terrain.ThinBarrier ? 1000 : TERRAIN_COST[t])

/** Whether `a` is stricter than `b` (for keeping the stricter class where two meet). */
export const isStricter = (a: Terrain, b: Terrain) => rank(a) > rank(b)

/**
 * What an IOF colour means for routing. `contour` (brown lines), `purple` (overprint, decided by
 * shape) and `black` (decided by line width) need more than the colour.
 */
export type ColourMeaning = Terrain | 'contour' | 'purple' | 'black'

export const IOF_MEANING: Record<IofColourId, ColourMeaning> = {
  white: Terrain.Forest,
  black: 'black',
  black50: Terrain.Impassable, // building 521
  black35: Terrain.Canopy,
  black20: Terrain.Canopy, // canopy 522
  brown: 'contour',
  brownBefore2024: 'contour',
  brown50: Terrain.Paved,
  brown30: Terrain.Paved,
  brown50Before2024: Terrain.Paved,
  brown30Before2024: Terrain.Paved,
  blue: Terrain.Impassable,
  blue70: Terrain.Impassable,
  blue50: Terrain.Impassable,
  blue30: Terrain.ShallowWater,
  yellow: Terrain.Open,
  yellow75: Terrain.Open,
  yellow50: Terrain.RoughOpen,
  green: Terrain.Fight,
  green60: Terrain.Walk,
  green30: Terrain.Slow,
  darkGreen: Terrain.Impassable,
  olive: Terrain.Impassable, // 520
  purple: 'purple',
  purple50: Terrain.Impassable, // out-of-bounds 709
}

export type Rgb = readonly [number, number, number]

export interface PaletteEntry {
  id: IofColourId
  rgb: Rgb
}

/** The IOF colours as pdf.js renders them. */
export const IOF_PALETTE: PaletteEntry[] = (Object.keys(IOF_RGB) as IofColourId[]).map((id) => ({
  id,
  rgb: IOF_RGB[id] as unknown as Rgb,
}))

/**
 * Overprint purples used by course planning programs (often not IOF purple): matched as IOF
 * purple. #a626ff is the app's own overprint colour.
 */
const EXTRA_PURPLES: Rgb[] = [
  [166, 38, 255],
  [217, 46, 152],
]

export interface ColourMatch {
  id: IofColourId
  /** CIEDE2000 distance to the matched colour. */
  distance: number
}

/** Nearest palette colour; cached per RGB value. */
export function colourMatcher(palette: readonly PaletteEntry[] = IOF_PALETTE) {
  const entries = [
    ...palette.map((p) => ({ id: p.id, lab: labOf(...p.rgb) })),
    ...EXTRA_PURPLES.map((rgb) => ({ id: 'purple' as IofColourId, lab: labOf(...rgb) })),
  ]
  const cache = new Map<number, ColourMatch>()
  return (r: number, g: number, b: number): ColourMatch => {
    const key = (r << 16) | (g << 8) | b
    let hit = cache.get(key)
    if (!hit) {
      const lab: Lab65 = labOf(r, g, b)
      let best = entries[0]
      let bestD = Infinity
      for (const e of entries) {
        const d = colourDistance(lab, e.lab)
        if (d < bestD) {
          bestD = d
          best = e
        }
      }
      hit = { id: best.id, distance: bestD }
      cache.set(key, hit)
    }
    return hit
  }
}

/** '#rrggbb' → [r, g, b]. */
export function parseHex(hex: string): Rgb {
  const n = parseInt(hex.slice(1, 7), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** How much farther (CIEDE2000) a second choice may be when the nearest colour is taken. */
const CALIBRATION_SLACK = 6

/**
 * Matches a map's own colours to palette colours. Each colour (most used first) takes its
 * nearest palette colour. If a more used colour already took it, whichever of the two is
 * nearer keeps it and the other moves to its next nearest, when that is almost as near:
 * maps exported with their own RGB palette keep green and dark green apart even when both
 * are nearest to IOF green.
 */
export function calibrate(colours: readonly { rgb: Rgb; weight: number }[], palette: readonly PaletteEntry[] = IOF_PALETTE) {
  const match = colourMatcher(palette)
  const entries = palette.map((p) => ({ id: p.id, lab: labOf(...p.rgb) }))
  const owner = new Map<IofColourId, { key: number; rgb: Rgb; distance: number }>()
  const result = new Map<number, ColourMatch>()
  /** The nearest palette colour not yet taken, or null. */
  const nextFree = (rgb: Rgb) => {
    const lab = labOf(...rgb)
    return (
      entries
        .filter((e) => !owner.has(e.id))
        .map((e) => ({ id: e.id, distance: colourDistance(lab, e.lab) }))
        .sort((a, b) => a.distance - b.distance)[0] ?? null
    )
  }
  const take = (key: number, rgb: Rgb, m: ColourMatch) => {
    owner.set(m.id, { key, rgb, distance: m.distance })
    result.set(key, m)
  }
  for (const { rgb } of [...colours].sort((a, b) => b.weight - a.weight)) {
    const key = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2]
    const nearest = match(...rgb)
    const holder = owner.get(nearest.id)
    if (!holder) {
      take(key, rgb, nearest)
      continue
    }
    const mine = nextFree(rgb)
    const theirs = nextFree(holder.rgb)
    // Either this colour moves on or the holder does: whichever costs less extra distance.
    const moveMine = mine && mine.distance <= nearest.distance + CALIBRATION_SLACK ? mine.distance - nearest.distance : Infinity
    const moveTheirs = theirs && theirs.distance <= holder.distance + CALIBRATION_SLACK ? theirs.distance - holder.distance : Infinity
    if (moveTheirs < moveMine && theirs) {
      owner.delete(nearest.id)
      take(holder.key, holder.rgb, theirs)
      take(key, rgb, nearest)
    } else if (moveMine < Infinity && mine) take(key, rgb, mine)
    else result.set(key, nearest)
  }
  return (r: number, g: number, b: number): ColourMatch => result.get((r << 16) | (g << 8) | b) ?? match(r, g, b)
}
