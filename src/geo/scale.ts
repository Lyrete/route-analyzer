/** Map coordinates are millimetres on the PDF page (paper at the original scale). */

export const MM_PER_PT = 25.4 / 72

/** Common orienteering map scales (denominators). */
export const SCALE_PRESETS = [3000, 4000, 5000, 7500, 10000, 15000] as const

export const DEFAULT_SCALE = 4000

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
