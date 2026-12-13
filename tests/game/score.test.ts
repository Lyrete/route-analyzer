import { describe, expect, it } from 'vitest'
import type { GameLeg } from '@/game/legs'
import { compareLeg, isBestChoice, rateDrawing } from '@/game/score'

// 1:1000 → 1 mm on paper is 1 m.
const SCALE = 1000

const leg: GameLeg = {
  label: '1–2',
  start: [0, 0],
  end: [0, 100],
  startKind: 'control',
  endKind: 'control',
  routes: [
    { id: 'long', waypoints: [[50, 50]] }, // ≈ 141.4 m
    { id: 'best', waypoints: [[20, 50]] }, // ≈ 107.7 m
    { id: 'tie', waypoints: [[-20.5, 50]] }, // ≈ 108.1 m, within 1 % of the best
  ],
}

describe('isBestChoice', () => {
  const comparison = compareLeg(leg, SCALE)

  it('accepts the shortest route and near ties', () => {
    expect(comparison.shortestId).toBe('best')
    expect(isBestChoice(comparison, 'best')).toBe(true)
    expect(isBestChoice(comparison, 'tie')).toBe(true)
  })

  it('rejects a clearly longer route', () => {
    expect(isBestChoice(comparison, 'long')).toBe(false)
  })
})

describe('rateDrawing', () => {
  it('counts a drawing close to the best route as optimal', () => {
    const r = rateDrawing(leg, [[21, 50]], SCALE)
    expect(r.rating).toBe('optimal')
    expect(r.best).toBeCloseTo(Math.hypot(20, 50) * 2)
  })

  it('rates a somewhat longer drawing as good, a much longer one as long', () => {
    expect(rateDrawing(leg, [[25, 50]], SCALE).rating).toBe('good') // ≈ 111.8 m, +3.8 %
    expect(rateDrawing(leg, [[50, 50]], SCALE).rating).toBe('long')
  })

  it('flags a drawing clearly shorter than the best route', () => {
    const r = rateDrawing(leg, [], SCALE) // straight line, 100 m, −7 %
    expect(r.rating).toBe('shorter')
    expect(r.ratio).toBeLessThan(0)
  })
})
