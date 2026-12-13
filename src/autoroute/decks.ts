import { forEachComponent, type TerrainGrid } from './grid'
import { Terrain } from './terrain'

/** How far (cells) a deck's side may lie from its area. */
const DECK_SIDE_REACH = 3

/**
 * Marks the walls along each deck's long sides, passable underneath, in `grid.deckEdges`: cells
 * of drawn wall lines (`lines`, not filled areas such as buildings) near the deck and level with
 * it along its main axis. Walls past its ends (where it's entered) stay closed.
 */
export function markDeckSides(grid: TerrainGrid, lines: Uint8Array) {
  const { width, height, cells } = grid
  const deck = grid.twoLevel!
  const sides = (grid.deckEdges = new Uint8Array(cells.length))
  const isWall = (c: number) => lines[c] && (cells[c] === Terrain.Impassable || cells[c] === Terrain.ThinBarrier)
  forEachComponent(deck, width, height, (pixels) => {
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
    const along = (c: number) => ((c % width) - x) * ux + (Math.floor(c / width) - y) * uy
    let lo = Infinity
    let hi = -Infinity
    for (const p of pixels) {
      lo = Math.min(lo, along(p))
      hi = Math.max(hi, along(p))
    }
    // Walls within reach: breadth-first out from the deck through anything.
    const dist = new Map<number, number>(pixels.map((p) => [p, 0]))
    let front = pixels
    for (let d = 1; d <= DECK_SIDE_REACH; d++) {
      const next: number[] = []
      for (const c of front) {
        const cx = c % width
        for (const n of [cx > 0 ? c - 1 : -1, cx < width - 1 ? c + 1 : -1, c - width, c + width]) {
          if (n < 0 || n >= cells.length || dist.has(n)) continue
          dist.set(n, d)
          next.push(n)
          if (isWall(n) && !deck[n] && along(n) >= lo && along(n) <= hi) sides[n] = 1
        }
      }
      front = next
    }
  })
}
