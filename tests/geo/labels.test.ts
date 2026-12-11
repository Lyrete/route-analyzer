import { describe, expect, it } from 'vitest'
import { placeLabels } from '@/geo/labels'

const W = 40
const H = 16

const boxOf = (c: number[]) => [c[0] - W / 2, c[1] - H / 2, c[0] + W / 2, c[1] + H / 2]
const overlaps = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

describe('placeLabels', () => {
  it('puts the label beside its line, not on it', () => {
    const path = [
      [0, 0],
      [200, 0],
    ]
    const at = placeLabels([{ id: 'a', path, width: W, height: H }]).get('a')!
    expect(at[0]).toBeCloseTo(100)
    // Off the line by half its height plus the gap.
    expect(Math.abs(at[1])).toBeCloseTo(H / 2 + 4)
  })

  it('avoids other lines, circles and labels', () => {
    // Two parallel lines 20 apart: the space between is too narrow for a label.
    const a = [
      [0, 0],
      [200, 0],
    ]
    const b = [
      [0, 20],
      [200, 20],
    ]
    const placed = placeLabels(
      [
        { id: 'a', path: a, width: W, height: H },
        { id: 'b', path: b, width: W, height: H },
      ],
      { circles: [{ center: [100, -12], radius: 10 }] },
    )
    const pa = placed.get('a')!
    const pb = placed.get('b')!
    expect(pa[1]).toBeLessThan(0) // below a, not between the lines
    expect(pb[1]).toBeGreaterThan(20) // above b
    expect(Math.hypot(pa[0] - 100, pa[1] + 12)).toBeGreaterThan(10 + H / 2) // moved away from the circle
    expect(overlaps(boxOf(pa), boxOf(pb))).toBe(false)
  })

  it('keeps labels of overlapping routes apart', () => {
    const path = [
      [0, 0],
      [300, 0],
    ]
    const placed = placeLabels([
      { id: 'a', path, width: W, height: H },
      { id: 'b', path, width: W, height: H },
      { id: 'c', path, width: W, height: H },
    ])
    const boxes = [...placed.values()].map(boxOf)
    expect(boxes).toHaveLength(3)
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i], boxes[j])).toBe(false)
  })

  it('leaves a label out when there is no free spot', () => {
    const path = [
      [0, 0],
      [30, 0],
    ]
    const placed = placeLabels([{ id: 'a', path, width: W, height: H }], {
      circles: [{ center: [15, 0], radius: 100 }],
    })
    expect(placed.has('a')).toBe(false)
  })
})
