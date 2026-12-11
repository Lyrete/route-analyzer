/** Map coordinates are millimetres on the PDF page (paper at the original scale). */

export const MM_PER_PT = 25.4 / 72

/**
 * Common orienteering map scales (denominators), named by typical use (ISSprOM 2019,
 * ISOM 2017). An `as const` object rather than an enum: `erasableSyntaxOnly` rules enums out.
 */
export const MapScale = {
  /** ISSprOM sprint maps. */
  Sprint: 4000,
  /** Sprint enlargement (allowed by ISSprOM). */
  SprintLarge: 3000,
  /** Park and school maps. */
  Park: 5000,
  /** Forest enlargement (e.g. older age classes). */
  ForestLarge: 7500,
  /** ISOM middle distance. */
  Middle: 10000,
  /** ISOM standard forest scale. */
  Forest: 15000,
} as const
export type MapScale = (typeof MapScale)[keyof typeof MapScale]

/** Scales offered in the scale pickers, largest map first. */
export const SCALE_PRESETS = [
  MapScale.SprintLarge,
  MapScale.Sprint,
  MapScale.Park,
  MapScale.ForestLarge,
  MapScale.Middle,
  MapScale.Forest,
] as const satisfies readonly MapScale[]

export const DEFAULT_SCALE: number = MapScale.Sprint

/** Paper millimetres at `scale` → metres on the ground. */
export function mmToGround(mm: number, scale: number): number {
  return (mm * scale) / 1000
}

/** Metres on the ground → paper millimetres at `scale`. */
export function groundToMm(metres: number, scale: number): number {
  return (metres * 1000) / scale
}

/** Factor by which the map grows on paper when going from `originalScale` to `targetScale`. */
export function enlargement(originalScale: number, targetScale: number): number {
  return originalScale / targetScale
}

export type Coord = readonly [number, number] | number[]

/** Polyline length in map units (paper mm). */
export function lineLength(coords: readonly Coord[]): number {
  let total = 0
  for (let i = 1; i < coords.length; i++) {
    total += Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1])
  }
  return total
}

export function formatDistance(metres: number): string {
  if (metres >= 10000) return `${(metres / 1000).toFixed(1)} km`
  if (metres >= 1000) return `${(metres / 1000).toFixed(2)} km`
  return `${Math.round(metres)} m`
}

export function formatScale(scale: number): string {
  return `1:${scale.toLocaleString('en-US').replace(/,/g, ' ')}`
}
