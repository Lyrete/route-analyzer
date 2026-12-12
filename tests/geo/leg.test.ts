import { describe, expect, it } from 'vitest'
import { compareRoutes, legUpRotation, midpoint, rotatedBounds, rotatePoint, routePath, trimLine } from '@/geo/leg'
import { MAP_STANDARDS } from '@/geo/standards'
import { overprintOnPage } from '@/geo/symbols'
import { MapScale } from '@/geo/scale'

const start = [0, 0]
const end = [100, 0]

describe('routePath', () => {
  it('puts the controls around the waypoints', () => {
    expect(routePath(start, [[50, 50]], end)).toEqual([start, [50, 50], end])
  })
})

describe('compareRoutes', () => {
  it('compares route lengths at the map scale', () => {
    const result = compareRoutes(
      [
        { id: 'straight', waypoints: [] },
        { id: 'detour', waypoints: [[50, 50]] },
      ],
      start,
      end,
      MapScale.Sprint,
    )
    expect(result.straight).toBe(400)
    expect(result.shortestId).toBe('straight')
    const [a, b] = result.routes
    expect(a).toMatchObject({ length: 400, diff: 0, diffRatio: 0, overStraight: 0 })
    expect(b.length).toBeCloseTo(565.69, 1)
    expect(b.diff).toBeCloseTo(165.69, 1)
    expect(b.diffRatio).toBeCloseTo(0.4142, 3)
    expect(b.overStraight).toBeCloseTo(0.4142, 3)
  })

  it('handles no routes', () => {
    expect(compareRoutes([], start, end, MapScale.Sprint)).toEqual({ straight: 400, shortestId: null, routes: [] })
  })
})

describe('trimLine', () => {
  it('cuts both ends of a straight line', () => {
    expect(trimLine([start, end], 2.5, 2.5)).toEqual([
      [2.5, 0],
      [97.5, 0],
    ])
  })

  it('cuts along a polyline across vertices', () => {
    const line = [
      [0, 0],
      [2, 0],
      [2, 10],
    ]
    expect(trimLine(line, 3, 1)).toEqual([
      [2, 1],
      [2, 9],
    ])
  })

  it('returns nothing when the circles overlap', () => {
    expect(trimLine([start, [4, 0]], 2.5, 2.5)).toEqual([])
  })
})

describe('midpoint', () => {
  it('finds the halfway point along a polyline', () => {
    expect(
      midpoint([
        [0, 0],
        [10, 0],
        [10, 10],
      ]),
    ).toEqual([10, 0])
  })
})

describe('overprintOnPage', () => {
  const sprint = MAP_STANDARDS['issprom-2019']
  const forest = MAP_STANDARDS['isom-2017']

  it('uses the spec sizes at the base scales', () => {
    // ISSprOM control circle ø 6.0 mm; ISOM ø 5.0 mm, start 6.0 mm, finish 4.0 / 6.0 mm.
    expect(overprintOnPage(sprint, MapScale.Sprint).radius).toBe(3)
    const isom = overprintOnPage(forest, MapScale.Forest)
    expect(isom.radius).toBe(2.5)
    expect(isom.startRadius).toBeCloseTo(6 / Math.sqrt(3))
    expect([isom.finishInner, isom.finishOuter]).toEqual([2, 3])
  })

  it('enlarges symbols with the map', () => {
    // ISOM drawn at 1:10 000: 150 %.
    expect(overprintOnPage(forest, MapScale.Middle).radius).toBeCloseTo(3.75)
    // A sprint map drawn at 1:3000: 133 %.
    expect(overprintOnPage(sprint, MapScale.SprintLarge).radius).toBeCloseTo(4)
  })
})

describe('legUpRotation', () => {
  // Rotating the map clockwise by r turns vectors on screen by -r (counter-clockwise is positive).
  const onScreen = (start: number[], end: number[]) => {
    const r = legUpRotation(start, end)
    const v = rotatePoint([end[0] - start[0], end[1] - start[1]], -r)
    return v.map((n) => Math.round(n * 1000) / 1000)
  }

  it('is zero when the finish is already north of the start', () => {
    expect(legUpRotation([0, 0], [0, 10])).toBeCloseTo(0)
  })

  it('turns any leg to point straight up', () => {
    expect(onScreen([0, 0], [10, 0])).toEqual([0, 10])
    expect(onScreen([5, 5], [5, -5])).toEqual([0, 10])
    expect(onScreen([0, 0], [3, 4])).toEqual([0, 5])
  })
})

describe('rotatedBounds', () => {
  it('bounds points after rotation', () => {
    const b = rotatedBounds(
      [
        [0, 0],
        [10, 0],
      ],
      Math.PI / 2,
    )
    expect(b.map((n) => Math.round(n))).toEqual([0, 0, 0, 10])
  })
})
