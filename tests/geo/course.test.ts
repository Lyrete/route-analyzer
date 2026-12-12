import { describe, expect, it } from 'vitest'
import { controlKind, controlLabel, courseLegs, numberPosition, startRotation } from '@/geo/course'

describe('controlKind / controlLabel', () => {
  it('treats a lone control as the start', () => {
    expect(controlKind(0, 1)).toBe('start')
    expect(controlLabel(0, 1)).toBe('S')
  })

  it('makes the last control the finish', () => {
    expect([0, 1].map((i) => controlKind(i, 2))).toEqual(['start', 'finish'])
    expect([0, 1, 2, 3, 4].map((i) => controlLabel(i, 5))).toEqual(['S', '1', '2', '3', 'F'])
  })
})

describe('courseLegs', () => {
  it('lists consecutive pairs', () => {
    const ids = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
    expect(courseLegs(ids)).toEqual([
      { startId: 'a', endId: 'b', label: 'S–1' },
      { startId: 'b', endId: 'c', label: '1–2' },
      { startId: 'c', endId: 'd', label: '2–F' },
    ])
  })

  it('has no legs with fewer than two controls', () => {
    expect(courseLegs([])).toEqual([])
    expect(courseLegs([{ id: 'a' }])).toEqual([])
  })
})

describe('numberPosition', () => {
  const close = (p: number[], q: number[]) => {
    expect(p[0]).toBeCloseTo(q[0])
    expect(p[1]).toBeCloseTo(q[1])
  }

  it('goes opposite a single line', () => {
    close(numberPosition([-10, 0], [0, 0], null, 2), [2, 0])
  })

  it('goes into the wide side of a bend', () => {
    // Lines go left and down: the widest gap is towards the upper right.
    const p = numberPosition([-10, 0], [0, 0], [0, -10], 2)
    close(p, [Math.SQRT2, Math.SQRT2])
  })

  it('goes beside a straight line', () => {
    const p = numberPosition([-10, 0], [0, 0], [10, 0], 2)
    expect(Math.abs(p[1])).toBeCloseTo(2)
    expect(p[0]).toBeCloseTo(0)
  })
})

describe('startRotation', () => {
  it('is 0 when the first control is straight up, clockwise positive', () => {
    expect(startRotation([0, 0], [0, 5])).toBeCloseTo(0)
    expect(startRotation([0, 0], [5, 0])).toBeCloseTo(Math.PI / 2)
  })
})
