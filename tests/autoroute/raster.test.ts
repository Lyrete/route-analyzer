import { describe, expect, it } from 'vitest'
import { costGrid, findPath } from '@/autoroute/pathfind'
import { calibratePalette, type MapImage, paletteClassifier, rasterTerrain } from '@/autoroute/raster'
import { type Rgb, Terrain } from '@/autoroute/terrain'
import { underpassLinks } from '@/autoroute/underpass'
import type { Coord } from '@/geo/leg'

const PAVED: Rgb = [248, 223, 199]
const BLACK: Rgb = [44, 46, 53]
const PURPLE: Rgb = [166, 38, 255]
const BROWN: Rgb = [206, 90, 36]
const WHITE: Rgb = [255, 255, 255]
const SIZE_MM = 10

/** A 10 × 10 mm paved map image at `k` pixels per mm, drawn with rectangles in page mm. */
function image(k: number, background: Rgb = PAVED) {
  const width = SIZE_MM * k
  const height = SIZE_MM * k
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) rgba.set([...background, 255], i * 4)
  /** Fills x0…x1, y0…y1 (page mm, y up). */
  const rect = (x0: number, y0: number, x1: number, y1: number, c: Rgb) => {
    for (let py = Math.round((SIZE_MM - y1) * k); py < Math.round((SIZE_MM - y0) * k); py++) {
      for (let px = Math.round(x0 * k); px < Math.round(x1 * k); px++) rgba.set([...c, 255], (py * width + px) * 4)
    }
  }
  /** Colours pixels whose centre (page mm) passes the test. */
  const paint = (test: (x: number, y: number) => boolean, c: Rgb) => {
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) if (test((px + 0.5) / k, SIZE_MM - (py + 0.5) / k)) rgba.set([...c, 255], (py * width + px) * 4)
    }
  }
  const map: MapImage = { rgba, width, height, toMap: [1 / k, 0, 0, -1 / k, 0, SIZE_MM] }
  return { map, rect, paint }
}

const OPTS = { extentMm: [0, 0, SIZE_MM, SIZE_MM] as const, pxPerMm: 8, uncrossableWidthMm: 0.3, minWallWidthMm: 0.12 }

const cellAt = (grid: { width: number; pxPerMm: number }, [x, y]: Coord) =>
  Math.floor((SIZE_MM - y) * grid.pxPerMm) * grid.width + Math.floor(x * grid.pxPerMm)

/** The classes across row y = 5 mm. */
function rowClasses(k: number) {
  const { map, rect } = image(k)
  rect(2.84, 0, 3.16, SIZE_MM, BLACK) // uncrossable wall, 0.32 mm
  rect(5.92, 0, 6.09, SIZE_MM, BLACK) // crossable wall, 0.17 mm
  rect(7.97, 0, 8.03, SIZE_MM, BLACK) // area edge, 0.06 mm
  const { grid } = rasterTerrain(map, OPTS)
  const at = (x: number) => grid.cells[cellAt(grid, [x, 5])]
  return { wall: at(3), fence: at(6), edge: Math.max(at(7.95), at(8), at(8.05)), between: at(4.5) }
}

describe('rasterTerrain', () => {
  it('tells walls, crossable walls and edges apart by width', () => {
    const r = rowClasses(16)
    expect(r.wall).toBe(Terrain.Impassable)
    expect(r.fence).toBe(Terrain.ThinBarrier)
    expect(r.edge).toBe(Terrain.Paved)
    expect(r.between).toBe(Terrain.Paved)
  })

  it('reads the same at different resolutions', () => {
    const a = rowClasses(12)
    const b = rowClasses(24)
    expect([a.wall, a.fence, a.edge]).toEqual([b.wall, b.fence, b.edge])
  })

  it("doesn't let a course line cut a gap in a wall", () => {
    const { map, rect } = image(16)
    rect(4.84, 0, 5.16, SIZE_MM, BLACK)
    rect(1, 4.82, 9, 5.18, PURPLE) // leg line from (1, 5) to (9, 5)
    const course = { controls: [[1, 5], [9, 5]] as Coord[], radius: 0.5, startRadius: 0.5, finishRadius: 0.5 }
    const { grid } = rasterTerrain(map, { ...OPTS, course })
    expect(grid.cells[cellAt(grid, [5, 5])]).toBe(Terrain.Impassable)
    expect(grid.cells[cellAt(grid, [3, 5])]).toBe(Terrain.Paved)
    expect(findPath(costGrid(grid, 3), cellAt(grid, [3, 5]), cellAt(grid, [7, 5]))).toBeNull()
  })

  it("doesn't let a course line crossing a wall at a shallow angle cut a gap in it", () => {
    const { map, rect, paint } = image(16)
    rect(4.84, 0, 5.16, SIZE_MM, BLACK)
    // Leg line 0.35 mm wide at 25° to the wall: it hides about 2 mm of it.
    const [a, b]: Coord[] = [[3.13, 1], [6.87, 9]]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    paint((x, y) => Math.abs((x - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0])) / len <= 0.175, PURPLE)
    const course = { controls: [a, b], radius: 0.5, startRadius: 0.5, finishRadius: 0.5 }
    const { grid } = rasterTerrain(map, { ...OPTS, course })
    expect(findPath(costGrid(grid, 3), cellAt(grid, [3, 5]), cellAt(grid, [7, 5]))).toBeNull()
  })

  it('keeps the end of a wall past a control circle', () => {
    const { map, rect, paint } = image(16)
    rect(4.84, 1, 5.16, 7.4, BLACK) // wall ending 0.8 mm past the circle
    const ctl: Coord = [5, 5]
    paint((x, y) => Math.abs(Math.hypot(x - ctl[0], y - ctl[1]) - 1.5) <= 0.175, PURPLE)
    const course = { controls: [[1, 1], ctl, [9, 1]] as Coord[], radius: 1.5, startRadius: 0.5, finishRadius: 0.5 }
    const { grid } = rasterTerrain(map, { ...OPTS, course })
    expect(grid.cells[cellAt(grid, [5, 7])]).toBe(Terrain.Impassable)
    // Across where the ring covers the wall: around its end (~2.9 mm), not straight through (2 mm).
    const path = findPath(costGrid(grid, 3), cellAt(grid, [4, 6.5]), cellAt(grid, [6, 6.5]))!
    expect(path.costs.at(-1)! / grid.pxPerMm).toBeGreaterThan(2.5)
  })

  it('keeps other purple as out-of-bounds, closing hatching into an area', () => {
    const { map, paint } = image(16)
    // Cross-hatching (0.25 mm lines, 0.9 mm apart) in two areas with a 0.8 mm road between them.
    const hatched = (x: number, y: number) => {
      if (!((x > 1 && x < 4.4) || (x > 5.2 && x < 9)) || y < 1 || y > 9) return false
      const u = (x + y) / Math.SQRT2
      const v = (x - y) / Math.SQRT2
      return ((u % 0.9) + 0.9) % 0.9 < 0.25 || ((v % 0.9) + 0.9) % 0.9 < 0.25
    }
    paint(hatched, PURPLE)
    const { grid } = rasterTerrain(map, OPTS)
    // Every cell of the areas is out of bounds; the road between them isn't.
    for (const x of [1.5, 2, 2.5, 3, 3.5, 4, 5.6, 6.5, 7.5, 8.5]) expect(grid.cells[cellAt(grid, [x, 5])]).toBe(Terrain.Impassable)
    for (const x of [4.6, 4.8, 5]) expect(grid.cells[cellAt(grid, [x, 5])]).toBe(Terrain.Paved)
    expect(grid.cells[cellAt(grid, [0.5, 5])]).toBe(Terrain.Paved)
  })

  it("doesn't close a narrow passage between walls", () => {
    const { map, rect } = image(16)
    rect(4.5, 0, 4.82, SIZE_MM, BLACK)
    rect(5.07, 0, 5.39, SIZE_MM, BLACK) // 0.25 mm (1 m) apart
    const { grid } = rasterTerrain(map, OPTS)
    expect(grid.cells[cellAt(grid, [4.95, 5])]).toBe(Terrain.Paved)
    expect(grid.cells[cellAt(grid, [4.66, 5])]).toBe(Terrain.Impassable)
  })

  it('joins a crossable wall cut by a contour into a crossable one', () => {
    const { map, rect } = image(16)
    rect(4.92, 0, 5.09, SIZE_MM, BLACK) // crossable wall, 0.17 mm
    rect(0, 4.87, SIZE_MM, 5.13, BROWN) // contour across it
    const { grid } = rasterTerrain(map, OPTS)
    expect(grid.cells[cellAt(grid, [5, 5])]).toBe(Terrain.ThinBarrier)
  })

  it('finds a striped deck: crossed on top, passed under at ground level', () => {
    const { map, rect, paint } = image(16)
    // A walkway along y 4.6…5.4 from x 2 to 8 with rails, over a north–south passage at x 3.5…6.5
    // (walls ending at the rails; a much narrower passage closes, as walls count as strict ground).
    rect(2, 4.29, 8, 4.61, BLACK)
    rect(2, 5.39, 8, 5.71, BLACK)
    paint((x, y) => x > 2 && x < 8 && y > 4.61 && y < 5.39 && (((x * 0.5 + y * 0.866) % 0.5) + 0.5) % 0.5 < 0.2, WHITE)
    for (const x0 of [3.18, 6.5]) {
      rect(x0, 0, x0 + 0.32, 4.29, BLACK)
      rect(x0, 5.71, x0 + 0.32, SIZE_MM, BLACK)
    }
    const { grid } = rasterTerrain(map, OPTS)
    expect(grid.twoLevel?.[cellAt(grid, [3, 5])]).toBe(1)
    expect(grid.twoLevel?.[cellAt(grid, [5, 5])]).toBe(1)
    const costs = costGrid(grid, 3)
    const length = (a: Coord, b: Coord) => {
      const path = findPath(costs, cellAt(grid, a), cellAt(grid, b))
      return path ? path.cells.length / grid.pxPerMm : null
    }
    // West to east only over the walkway; north to south under it.
    expect(length([1, 5], [8.5, 5])).toBeLessThan(8.5)
    expect(length([5, 2], [5, 8])).toBeLessThan(7)
  })

  it('finds a tunnel from two rows of dashes across a wall', () => {
    const { map, rect } = image(16)
    rect(0, 4.84, SIZE_MM, 5.16, BLACK) // wall across the passage
    for (const x of [4.5, 5.3]) for (let y = 3.6; y < 6.4; y += 0.4) rect(x, y, x + 0.2, y + 0.2, BLACK)
    const { grid } = rasterTerrain(map, OPTS)
    expect(grid.underpasses).toHaveLength(1)
    const costs = costGrid(grid, 3)
    const links = underpassLinks(grid, costs, grid.underpasses!)
    expect(findPath(costs, cellAt(grid, [5, 3]), cellAt(grid, [5, 7]))).toBeNull()
    expect(findPath(costs, cellAt(grid, [5, 3]), cellAt(grid, [5, 7]), links)).not.toBeNull()
  })

  describe('north lines', () => {
    const OLIVE: Rgb = [187, 184, 51] // out of bounds
    const GREEN: Rgb = [0, 166, 81] // a blue line printed under olive: passable green
    const MM = 70
    /** A 70 × 70 mm out-of-bounds image (10 px per mm) with green vertical lines at `xs` (page mm). */
    function northImage(xs: number[]) {
      const k = 10
      const width = MM * k
      const rgba = new Uint8ClampedArray(width * width * 4)
      const rect = (x0: number, y0: number, x1: number, y1: number, c: Rgb) => {
        for (let py = Math.round((MM - y1) * k); py < Math.round((MM - y0) * k); py++) {
          for (let px = Math.round(x0 * k); px < Math.round(x1 * k); px++) rgba.set([...c, 255], (py * width + px) * 4)
        }
      }
      rect(0, 0, MM, MM, OLIVE)
      for (const x of xs) rect(x - 0.09, 0, x + 0.09, MM, GREEN)
      const map: MapImage = { rgba, width, height: width, toMap: [1 / k, 0, 0, -1 / k, 0, MM] }
      // Two colours are too few to calibrate the palette on.
      return { map, rect, opts: { ...OPTS, extentMm: [0, 0, MM, MM] as const, classify: paletteClassifier() } }
    }
    const at = (grid: { width: number; pxPerMm: number; cells: Uint8Array }, x: number, y: number) =>
      grid.cells[Math.floor((MM - y) * grid.pxPerMm) * grid.width + Math.floor(x * grid.pxPerMm)]

    it('removes evenly spaced lines, keeping walls that cross or lie over them', () => {
      const { map, rect, opts } = northImage([10, 30, 50])
      rect(5, 34.84, 65, 35.16, BLACK) // wall across the lines
      rect(49.84, 20, 50.16, 30, BLACK) // wall lying over a line
      const { grid } = rasterTerrain(map, opts)
      expect(at(grid, 30, 20)).toBe(Terrain.Impassable)
      expect(at(grid, 30, 35)).toBe(Terrain.Impassable)
      expect(at(grid, 50, 25)).toBe(Terrain.Impassable)
      // No corridor left along the line through out of bounds.
      for (let y = 1; y < MM; y += 0.5) expect(at(grid, 30, y)).toBe(Terrain.Impassable)
    })

    it('keeps unevenly spaced lines', () => {
      const { map, opts } = northImage([10, 25, 50])
      const { grid } = rasterTerrain(map, opts)
      expect(at(grid, 25, 20)).not.toBe(Terrain.Impassable)
    })
  })

  it("doesn't turn speckle into barriers", () => {
    const { map } = image(16)
    let seed = 7
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < map.width * map.height; i++) if (random() < 0.01) map.rgba.set([...BLACK, 255], i * 4)
    const { grid } = rasterTerrain(map, OPTS)
    expect(grid.cells.some((c) => c === Terrain.Impassable || c === Terrain.ThinBarrier)).toBe(false)
  })
})

describe('calibratePalette', () => {
  it('reads a map exported with shifted colours', () => {
    const { map, rect } = image(8, [250, 250, 245])
    // An RGB export's olive, green and dark green, and paving with a warm cast.
    rect(0, 0, 3, 3, [200, 185, 83])
    rect(3, 0, 6, 3, [66, 186, 83])
    rect(6, 0, 9, 3, [52, 146, 64])
    rect(0, 4, 5, 8, [245, 215, 185])
    const classify = calibratePalette(map)
    expect(classify(200, 185, 83)).toBe(Terrain.Impassable)
    expect(classify(66, 186, 83)).toBe(Terrain.Fight)
    expect(classify(52, 146, 64)).toBe(Terrain.Impassable)
    expect(classify(245, 215, 185)).toBe(Terrain.Paved)
    expect(classify(250, 250, 245)).toBe(Terrain.Forest)
  })
})
