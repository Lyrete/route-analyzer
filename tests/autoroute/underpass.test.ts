import { describe, expect, it } from 'vitest'
import { createGrid, toCell } from '@/autoroute/grid'
import { costGrid, findPath } from '@/autoroute/pathfind'
import { Terrain } from '@/autoroute/terrain'
import { type Dash, findUnderpasses, underpassLinks } from '@/autoroute/underpass'
import type { Coord } from '@/geo/leg'

/** `n` dashes 0.15 mm long with 0.18 mm gaps from `start` along direction `u` (page mm). */
function dashRow(start: Coord, u: Coord, n: number): Dash[] {
  return Array.from({ length: n }, (_, i) => {
    const s = i * 0.33
    return { a: [start[0] + u[0] * s, start[1] + u[1] * s], b: [start[0] + u[0] * (s + 0.15), start[1] + u[1] * (s + 0.15)] }
  })
}

describe('findUnderpasses', () => {
  it('pairs two parallel rows of dashes into a passage between them', () => {
    const found = findUnderpasses([...dashRow([1, 1], [1, 0], 4), ...dashRow([1, 2.4], [1, 0], 4)])
    expect(found).toHaveLength(1)
    const { a, b } = found[0]
    const [left, right] = a[0] < b[0] ? [a, b] : [b, a]
    expect(left[0]).toBeCloseTo(1)
    expect(right[0]).toBeCloseTo(2.14)
    expect(left[1]).toBeCloseTo(1.7)
  })

  it('ignores a single row and side-by-side strokes (stair rungs, fence ticks)', () => {
    expect(findUnderpasses(dashRow([1, 1], [1, 0], 6))).toHaveLength(0)
    // Rungs: short vertical strokes next to each other, two rows of them.
    const rungs = (y: number) => Array.from({ length: 5 }, (_, i): Dash => ({ a: [1 + i * 0.3, y], b: [1 + i * 0.3, y + 0.3] }))
    expect(findUnderpasses([...rungs(1), ...rungs(2.4)])).toHaveLength(0)
  })

  it('takes finely dashed lines as sides too', () => {
    const found = findUnderpasses([], [
      { a: [1, 1], b: [3, 1] },
      { a: [1, 2], b: [3, 2] },
    ])
    expect(found).toHaveLength(1)
  })
})

describe('underpassLinks', () => {
  /**
   * A 20×20 mm paved page, 2 cells per mm, with an out-of-bounds road (x 8–12 mm) between two
   * walls running north–south. An underpass crosses it at y = 10 mm; its dashed sides stop
   * short of the walls.
   */
  function roadWithUnderpass() {
    const g = createGrid([0, 0, 20, 20], 2, Terrain.Paved)
    for (let y = 0; y < g.height; y++) for (let x = 15; x <= 24; x++) g.cells[y * g.width + x] = Terrain.Impassable
    g.underpasses = [{ a: [8.5, 10], b: [11.5, 10] }]
    return g
  }

  it('leads through the walls over the passage to the ground beyond', () => {
    const g = roadWithUnderpass()
    const costs = costGrid(g, 3)
    const links = underpassLinks(g, costs, g.underpasses!)
    expect(links).toHaveLength(1)
    const xs = [links[0].from, links[0].to].map((i) => i % g.width).sort((p, q) => p - q)
    expect(xs[0]).toBe(14)
    expect(xs[1]).toBe(25)
    const cell = (p: Coord) => {
      const [x, y] = toCell(g, p)
      return Math.floor(y) * g.width + Math.floor(x)
    }
    expect(findPath(costs, cell([4, 4]), cell([16, 4]))).toBeNull()
    expect(findPath(costs, cell([4, 4]), cell([16, 4]), links)).not.toBeNull()
  })

  it('makes no link when an end stays shut in', () => {
    const g = roadWithUnderpass()
    // The road is much wider than the passage reaches.
    for (let y = 0; y < g.height; y++) for (let x = 25; x <= 39; x++) g.cells[y * g.width + x] = Terrain.Impassable
    expect(underpassLinks(g, costGrid(g, 3), g.underpasses!)).toHaveLength(0)
  })
})
