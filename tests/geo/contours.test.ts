import { describe, expect, it } from 'vitest'
import { climbEstimate, contourClassifier, crossingShape, detectContourInterval, findCrossings } from '@/geo/contours'
import { MAP_STANDARD_IDS, MAP_STANDARDS } from '@/geo/standards'

describe.each(MAP_STANDARD_IDS)('contour colour (%s)', (id) => {
  const isContour = contourClassifier(MAP_STANDARDS[id].palette)

  it('accepts contour brown, its shades and anti-aliased edges', () => {
    expect(isContour(209, 92, 0)).toBe(true)
    expect(isContour(180, 90, 30)).toBe(true)
    expect(isContour(220, 120, 40)).toBe(true)
    expect(isContour(213, 117, 64)).toBe(true) // 75 % over white
    expect(isContour(220, 115, 13)).toBe(true) // 75 % over yellow
    // Official browns as pdf.js renders them: 25 75 100 0 (2024) and 0 56 100 18 (before).
    expect(isContour(206, 90, 36)).toBe(true)
    expect(isContour(224, 113, 30)).toBe(true)
  })

  it('rejects other map colours', () => {
    expect(isContour(255, 186, 54)).toBe(false) // ISOM yellow #FFBA35
    expect(isContour(255, 200, 0)).toBe(false) // yellow
    expect(isContour(255, 221, 155)).toBe(false) // yellow 50 %
    expect(isContour(232, 167, 116)).toBe(false) // brown 50 % (paved area)
    expect(isContour(229, 200, 165)).toBe(false) // light brown fill
    expect(isContour(240, 200, 170)).toBe(false) // faint edge pixel
    expect(isContour(140, 150, 60)).toBe(false) // olive green
    expect(isContour(0, 0, 0)).toBe(false)
    expect(isContour(255, 255, 255)).toBe(false)
    expect(isContour(128, 128, 128)).toBe(false)
    expect(isContour(166, 38, 255)).toBe(false) // overprint purple
    expect(isContour(0, 150, 60)).toBe(false) // green
    expect(isContour(0, 120, 220)).toBe(false) // blue
    expect(isContour(200, 30, 30)).toBe(false) // red (not on the palette, far from brown)
    expect(isContour(230, 60, 40)).toBe(false) // orange-red
    // Official colours as pdf.js renders them.
    expect(isContour(235, 173, 132)).toBe(false) // brown 50 % paved area
    expect(isContour(243, 200, 171)).toBe(false) // brown 30 % paved area
    expect(isContour(255, 189, 86)).toBe(false) // yellow 100 %
    expect(isContour(255, 205, 126)).toBe(false) // yellow 75 %
    expect(isContour(171, 167, 56)).toBe(false) // olive green
    expect(isContour(167, 73, 165)).toBe(false) // course purple
    expect(isContour(44, 46, 53)).toBe(false) // black 100 %
  })
})

describe('findCrossings', () => {
  const samples = (s: string) => [...s].map((c) => c === '#')

  it('counts thin runs at their centres', () => {
    // 0.1 mm steps: runs of 2 samples at indices 3–4 and 10–11.
    expect(findCrossings(samples('...##.....##...'), 0.1)).toEqual([
      expect.closeTo(0.35, 6),
      expect.closeTo(1.05, 6),
    ])
  })

  it('ignores long runs (route along a contour)', () => {
    expect(findCrossings(samples(`..${'#'.repeat(20)}..##..`), 0.1)).toHaveLength(1)
  })

  it('merges a run broken by a single gap sample', () => {
    expect(findCrossings(samples('...#.#.....'), 0.05)).toHaveLength(1)
  })
})

describe('climbEstimate', () => {
  it('gives the total without a height difference', () => {
    expect(climbEstimate(4, 2.5)).toEqual({ total: 10 })
  })

  it('splits into climb and descent', () => {
    expect(climbEstimate(4, 2.5, 5)).toEqual({ total: 10, climb: 7.5, descent: 2.5, inconsistent: false })
    expect(climbEstimate(4, 2.5, -5)).toMatchObject({ climb: 2.5, descent: 7.5 })
  })

  it('flags a height difference the crossings cannot explain', () => {
    expect(climbEstimate(1, 2.5, 10)).toMatchObject({ climb: 6.25, descent: 0, inconsistent: true })
  })
})

describe('detectContourInterval', () => {
  it('reads common phrasings', () => {
    expect(detectContourInterval('Scale 1:4000 Equidistance 2.5 m')).toBe(2.5)
    expect(detectContourInterval('Contour interval: 5 m')).toBe(5)
    expect(detectContourInterval('Mittakaava 1:4000 käyräväli 2,5 m')).toBe(2.5)
    expect(detectContourInterval('Ekvidistans 2 m')).toBe(2)
  })

  it('returns null when there is none', () => {
    expect(detectContourInterval('Scale 1:4000, 2.5 m path')).toBeNull()
    expect(detectContourInterval('Equidistance 2.5 mm')).toBeNull()
  })
})

describe('crossingShape', () => {
  const PX_PER_MM = 14
  const shape = (isBrown: (x: number, y: number) => boolean, cx = 0, cy = 0) =>
    crossingShape(isBrown, cx, cy, PX_PER_MM)

  it('sees a thin straight line as a contour', () => {
    expect(shape((_x, y) => y >= 0 && y <= 1)).toBe('line')
  })

  it('sees a diagonal one-pixel line as a contour', () => {
    expect(shape((x, y) => x === y)).toBe('line')
  })

  it('sees a gently curved line as a contour', () => {
    // Circle of radius 60 px through the origin.
    expect(shape((x, y) => Math.abs(Math.hypot(x, y - 60) - 60) <= 1)).toBe('line')
  })

  it('sees a dot as a blob (knoll)', () => {
    expect(shape((x, y) => Math.hypot(x, y) <= 6)).toBe('blob')
  })

  it('sees a short stroke as a blob (text)', () => {
    expect(shape((x, y) => Math.abs(y) <= 1 && Math.abs(x) <= 8)).toBe('blob')
  })

  it('sees a line with tags as tagged (earth bank)', () => {
    const tagged = (x: number, y: number) =>
      (y >= 0 && y <= 1) || (((x % 12) + 12) % 12 <= 1 && y >= 2 && y <= 9)
    expect(shape(tagged)).toBe('tagged')
  })
})
