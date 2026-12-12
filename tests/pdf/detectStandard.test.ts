import { describe, expect, it } from 'vitest'
import { colourGroup } from '@/pdf/detectStandard'

describe('colourGroup', () => {
  it('groups typical map colours', () => {
    expect(colourGroup(255, 255, 255)).toBe('white')
    expect(colourGroup(206, 90, 36)).toBe('contour')
    expect(colourGroup(155, 156, 159)).toBe('buildingGrey')
    expect(colourGroup(216, 217, 218)).toBe('canopy')
    expect(colourGroup(54, 182, 75)).toBe('green')
    expect(colourGroup(255, 189, 86)).toBe('yellow')
    // RGB-exported PDFs use pure black.
    expect(colourGroup(0, 0, 0)).toBe('black')
  })

  it('tells apart the tints only one standard uses', () => {
    expect(colourGroup(243, 200, 171)).toBe('paved30') // brown 30 %, sprint only
    expect(colourGroup(235, 173, 132)).toBe('paved50')
    expect(colourGroup(169, 232, 251)).toBe('blue30') // sprint only
    expect(colourGroup(111, 218, 248)).toBe('blue')
    expect(colourGroup(255, 205, 126)).toBe('yellow75') // forest only
  })

  it('leaves unrelated colours as other', () => {
    expect(colourGroup(200, 20, 120)).toBe('other')
  })
})
