import { describe, expect, it } from 'vitest'
import { basePixelsPerMm } from '@/pdf/renderRegion'

describe('basePixelsPerMm', () => {
  it('caps small pages at ~400 dpi', () => {
    expect(basePixelsPerMm([210, 297])).toBe(16)
  })

  it('fits an A3 page into the pixel budget', () => {
    const px = basePixelsPerMm([297, 420])
    expect(px).toBeCloseTo(11.6, 1)
    expect(297 * px * 420 * px).toBeLessThanOrEqual(4096 * 4096 + 1)
  })

  it('respects the maximum side length for long, narrow pages', () => {
    const px = basePixelsPerMm([2000, 100])
    expect(2000 * px).toBeLessThanOrEqual(8192)
  })
})
