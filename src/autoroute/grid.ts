import type { Coord } from '@/geo/leg'
import { Terrain } from './terrain'
import type { Underpass } from './underpass'

/**
 * The routing grid: one terrain class per cell. Cell (0, 0) is the top-left corner of the
 * area; map coordinates are page millimetres with y up.
 */
export interface TerrainGrid {
  width: number
  height: number
  /** Cells per map millimetre. */
  pxPerMm: number
  /** Map position of the grid's top-left corner. */
  left: number
  top: number
  cells: Uint8Array
  /**
   * Cells of two-level structures (ISSprOM 512.3 Area runnable at lower level): a bridge or
   * deck you can run on, with runnable ground underneath. `cells` hold the upper level.
   */
  twoLevel?: Uint8Array
  /** Cells of wall lines drawn along a deck's edges: at ground level you pass under them. */
  deckEdges?: Uint8Array
  /** Underpasses and tunnels (ISSprOM 512.2), passed from end to end below what's drawn over them. */
  underpasses?: Underpass[]
}

export function createGrid(extentMm: readonly number[], pxPerMm: number, fill: Terrain = Terrain.Outside): TerrainGrid {
  const [minX, minY, maxX, maxY] = extentMm
  const width = Math.max(1, Math.ceil((maxX - minX) * pxPerMm))
  const height = Math.max(1, Math.ceil((maxY - minY) * pxPerMm))
  return { width, height, pxPerMm, left: minX, top: maxY, cells: new Uint8Array(width * height).fill(fill) }
}

/** Map millimetres → continuous cell coordinates (x right, y down). */
export const toCell = (g: TerrainGrid, p: Coord): [number, number] => [(p[0] - g.left) * g.pxPerMm, (g.top - p[1]) * g.pxPerMm]

/** Centre of cell `index` in map millimetres. */
export function cellCentre(g: TerrainGrid, index: number): [number, number] {
  const x = index % g.width
  const y = (index - x) / g.width
  return [g.left + (x + 0.5) / g.pxPerMm, g.top - (y + 0.5) / g.pxPerMm]
}

/** Calls `visit` with each 8-connected component's pixels and bounding box size (pixels). */
export function forEachComponent(m: Uint8Array, width: number, height: number, visit: (pixels: number[], size: [number, number]) => void) {
  const seen = new Uint8Array(m.length)
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue
    const pixels = [s]
    seen[s] = 1
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity
    for (let k = 0; k < pixels.length; k++) {
      const p = pixels[k]
      const x = p % width
      const y = (p - x) / width
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const q = ny * width + nx
          if (m[q] && !seen[q]) {
            seen[q] = 1
            pixels.push(q)
          }
        }
      }
    }
    visit(pixels, [x1 - x0 + 1, y1 - y0 + 1])
  }
}
