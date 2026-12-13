import { describe, expect, it } from 'vitest'
import { applyFixes, fixLinks } from '@/autoroute/fixes'
import { createGrid, type TerrainGrid } from '@/autoroute/grid'
import { costGrid, findPath, segmentCost, smoothPath, snap } from '@/autoroute/pathfind'
import { Terrain } from '@/autoroute/terrain'

/** A 20×20 paved grid, 1 px per mm, page mm = cell coordinates with y up. */
function grid(): TerrainGrid {
  return createGrid([0, 0, 20, 20], 1, Terrain.Paved)
}
const at = (g: TerrainGrid, x: number, y: number) => y * g.width + x
function wall(g: TerrainGrid, x: number, y0: number, y1: number, t: Terrain = Terrain.Impassable) {
  for (let y = y0; y <= y1; y++) g.cells[at(g, x, y)] = t
}
const route = (g: TerrainGrid, a: [number, number], b: [number, number], penalty = 3) => {
  const c = costGrid(g, penalty)
  const path = findPath(c, at(g, ...a), at(g, ...b))
  return { c, path }
}

describe('findPath', () => {
  it('goes straight on open ground', () => {
    const g = grid()
    const { c, path } = route(g, [2, 10], [17, 10])
    expect(path!.costs.at(-1)).toBeCloseTo(15)
    expect(smoothPath(c, path!)).toEqual([at(g, 2, 10), at(g, 17, 10)])
  })

  it('goes round a wall through its gap', () => {
    const g = grid()
    wall(g, 10, 0, 14)
    wall(g, 10, 16, 19)
    const { c, path } = route(g, [2, 10], [17, 10])
    expect(path!.cells).toContain(at(g, 10, 15))
    for (const cell of smoothPath(c, path!)) expect(Number.isFinite(c.cost[cell])).toBe(true)
  })

  it('returns null when there is no way through', () => {
    const g = grid()
    wall(g, 10, 0, 19)
    expect(route(g, [2, 10], [17, 10]).path).toBeNull()
  })

  it('goes round slow ground when that is faster', () => {
    const g = grid()
    for (let x = 6; x <= 13; x++) wall(g, x, 6, 14, Terrain.Fight)
    const { path } = route(g, [2, 10], [17, 10])
    expect(path!.cells.some((cell) => g.cells[cell] === Terrain.Fight)).toBe(false)
  })

  it('crosses a thin barrier only when going round costs more than the penalty', () => {
    const g = grid()
    wall(g, 10, 0, 18, Terrain.ThinBarrier)
    expect(route(g, [2, 10], [17, 10], 3).path!.cells).toContain(at(g, 10, 10))
    expect(route(g, [2, 10], [17, 10], 50).path!.cells).toContain(at(g, 10, 19))
  })
})

describe('wall buffer', () => {
  it('keeps a route off a wall where there is room, but still uses narrow gaps', () => {
    const g = grid()
    for (let x = 0; x < 20; x++) g.cells[at(g, x, 4)] = Terrain.Impassable
    const plain = findPath(costGrid(g, 3), at(g, 2, 5), at(g, 17, 5))!
    const buffered = findPath(costGrid(g, 3, { cells: 3, penalty: 0.3 }), at(g, 2, 5), at(g, 17, 5))!
    const rows = (cells: number[]) => cells.map((c) => Math.floor(c / g.width))
    expect(Math.max(...rows(plain.cells))).toBe(5)
    expect(Math.max(...rows(buffered.cells))).toBeGreaterThanOrEqual(7)

    wall(g, 10, 0, 18)
    expect(findPath(costGrid(g, 3, { cells: 3, penalty: 0.3 }), at(g, 2, 10), at(g, 17, 10))!.cells).toContain(at(g, 10, 19))
  })
})

describe('two-level structures', () => {
  /**
   * A bridge (deck columns 9–10, rows 2–17) with walls along both sides, over an out-of-bounds
   * road (rows 8–11). Paved ground everywhere else.
   */
  function bridge() {
    const g = grid()
    g.twoLevel = new Uint8Array(g.cells.length)
    g.deckEdges = new Uint8Array(g.cells.length)
    for (let y = 8; y <= 11; y++) for (let x = 0; x < 20; x++) g.cells[at(g, x, y)] = Terrain.Impassable
    for (let y = 2; y <= 17; y++) {
      for (const x of [9, 10]) {
        g.twoLevel[at(g, x, y)] = 1
        g.cells[at(g, x, y)] = Terrain.Paved
      }
      for (const x of [8, 11]) {
        g.cells[at(g, x, y)] = Terrain.Impassable
        g.deckEdges[at(g, x, y)] = 1
      }
    }
    return g
  }

  it('passes under a bridge at ground level beside the road', () => {
    const g = bridge()
    const path = findPath(costGrid(g, 3), at(g, 2, 4), at(g, 17, 4))!
    expect(path.costs.at(-1)).toBeCloseTo(15)
    expect(path.levels.every((l) => l === 0)).toBe(true)
  })

  it('crosses the road on the bridge, getting on and off only at its ends', () => {
    const g = bridge()
    const path = findPath(costGrid(g, 3), at(g, 9, 0), at(g, 3, 15))!
    path.cells.forEach((c, k) => {
      const y = Math.floor(c / g.width)
      if (y >= 8 && y <= 11) expect(path.levels[k]).toBe(1)
      if (k > 0 && path.levels[k] !== path.levels[k - 1]) expect(y <= 2 || y >= 17).toBe(true)
    })
  })

  it("doesn't drop from the deck's open end to the ground under it", () => {
    const g = bridge()
    // Walls along the ramp (not deck edges): from the end you can only go onto the deck.
    for (let y = 0; y <= 1; y++) for (const x of [8, 11]) g.cells[at(g, x, y)] = Terrain.Impassable
    // Beside the bridge above the road: reachable only by passing under the deck from its end.
    expect(findPath(costGrid(g, 3), at(g, 9, 0), at(g, 3, 5))).toBeNull()
    expect(findPath(costGrid(g, 3), at(g, 9, 0), at(g, 3, 15))).not.toBeNull()
  })

  it('keeps the road closed under the bridge', () => {
    const g = bridge()
    for (let y = 2; y <= 17; y++) for (const x of [9, 10]) g.cells[at(g, x, y)] = Terrain.Impassable
    // With the deck itself closed, nothing gets across: the ground under it is the road.
    expect(findPath(costGrid(g, 3), at(g, 9, 0), at(g, 9, 19))).toBeNull()
  })
})

describe('segmentCost', () => {
  it('is blocked by an impassable cell and by corner-touching cells', () => {
    const g = grid()
    g.cells[at(g, 5, 5)] = Terrain.Impassable
    let c = costGrid(g, 3)
    expect(segmentCost(c, at(g, 2, 5), at(g, 8, 5))).toBe(Infinity)
    const h = grid()
    h.cells[at(h, 5, 4)] = Terrain.Impassable
    h.cells[at(h, 4, 5)] = Terrain.Impassable
    c = costGrid(h, 3)
    expect(segmentCost(c, at(h, 4, 4), at(h, 5, 5))).toBe(Infinity)
  })
})

describe('snap', () => {
  it('moves a start off a wall to the nearest passable cell', () => {
    const g = grid()
    wall(g, 10, 0, 19)
    const c = costGrid(g, 3)
    expect([at(g, 9, 10), at(g, 11, 10)]).toContain(snap(c, 10.5, 10.5, 2))
    expect(snap(c, 10.5, 10.5, 0.4)).toBeNull()
  })
})

describe('fixes', () => {
  it('draws barriers and areas into the grid', () => {
    const g = grid()
    applyFixes(g, {
      barriers: [[[10, 0], [10, 20]]],
      links: [],
      areas: [{ polygon: [[0, 0], [5, 0], [5, 5], [0, 5]], terrain: 'impassable' }],
    })
    expect(g.cells[at(g, 10, 10)]).toBe(Terrain.Impassable)
    expect(g.cells[at(g, 2, 17)]).toBe(Terrain.Impassable) // y up: page y 2 is row 17
    expect(route(g, [2, 10], [17, 10]).path).toBeNull()
  })

  it('links cross a barrier between their ends only, one way when asked', () => {
    const g = grid()
    // A bridge from (8, 10) to (12, 10) over an impassable river.
    applyFixes(g, { barriers: [[[10, 0], [10, 20]]], links: [], areas: [] })
    const c = costGrid(g, 3)
    const links = fixLinks(g, c, { barriers: [], links: [{ path: [[8, 10], [12, 10]] }], areas: [] })
    expect(links).toHaveLength(1)
    const path = findPath(c, at(g, 2, 9), at(g, 17, 9), links)!
    expect(path.linkStarts).toHaveLength(1)
    const kept = smoothPath(c, path)
    expect(kept).toContain(links[0].from)
    expect(kept).toContain(links[0].to)

    const oneWay = fixLinks(g, c, { barriers: [], links: [{ path: [[12, 10], [8, 10]], oneWay: true }], areas: [] })
    expect(findPath(c, at(g, 2, 9), at(g, 17, 9), oneWay)).toBeNull()
    expect(findPath(c, at(g, 17, 9), at(g, 2, 9), oneWay)).not.toBeNull()
  })
})
