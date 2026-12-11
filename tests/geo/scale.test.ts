import { describe, expect, it } from 'vitest'
import { enlargement, formatDistance, formatScale, groundToMm, lineLength, MapScale, mmToGround } from '@/geo/scale'

describe('scale conversions', () => {
  it('converts paper mm to ground metres', () => {
    expect(mmToGround(100, MapScale.Sprint)).toBe(400)
    expect(mmToGround(50, MapScale.Sprint)).toBe(200)
    expect(mmToGround(1, MapScale.Forest)).toBe(15)
  })

  it('converts ground metres back to paper mm', () => {
    expect(groundToMm(400, MapScale.Sprint)).toBe(100)
    expect(groundToMm(300, MapScale.SprintLarge)).toBe(100)
  })

  it('computes enlargement between scales', () => {
    expect(enlargement(MapScale.Sprint, MapScale.SprintLarge)).toBeCloseTo(4 / 3)
    expect(enlargement(MapScale.Sprint, MapScale.Sprint)).toBe(1)
    expect(enlargement(MapScale.Sprint, MapScale.Park)).toBe(0.8)
  })
})

describe('lineLength', () => {
  it('sums segment lengths', () => {
    expect(
      lineLength([
        [0, 0],
        [30, 40],
        [30, 0],
      ]),
    ).toBe(90)
  })

  it('is zero for fewer than two points', () => {
    expect(lineLength([])).toBe(0)
    expect(lineLength([[5, 5]])).toBe(0)
  })
})

describe('formatting', () => {
  it('formats distances', () => {
    expect(formatDistance(399.6)).toBe('400 m')
    expect(formatDistance(1234)).toBe('1.23 km')
    expect(formatDistance(12345)).toBe('12.3 km')
  })

  it('formats scales', () => {
    expect(formatScale(MapScale.Sprint)).toBe('1:4 000')
    expect(formatScale(MapScale.Forest)).toBe('1:15 000')
  })
})
