import { describe, expect, it } from 'vitest'
import { climbEstimate, crossingShape, detectContourInterval, findCrossings, isContourBrown } from '@/geo/contours'

describe('isContourBrown', () => {
  it('accepts contour brown and its darker / slightly lighter tones', () => {
    expect(isContourBrown(209, 92, 0)).toBe(true)
    expect(isContourBrown(180, 90, 30)).toBe(true)
    expect(isContourBrown(220, 120, 40)).toBe(true)
  })

  it('rejects paved-area fill, faint anti-aliasing and other map colours', () => {
    expect(isContourBrown(229, 200, 165)).toBe(false) // light brown fill
    expect(isContourBrown(240, 200, 170)).toBe(false) // faint edge pixel
    expect(isContourBrown(0, 0, 0)).toBe(false)
    expect(isContourBrown(255, 255, 255)).toBe(false)
    expect(isContourBrown(128, 128, 128)).toBe(false)
    expect(isContourBrown(166, 38, 255)).toBe(false) // overprint purple
    expect(isContourBrown(0, 150, 60)).toBe(false) // green
    expect(isContourBrown(0, 120, 220)).toBe(false) // blue
    expect(isContourBrown(255, 200, 0)).toBe(false) // yellow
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
