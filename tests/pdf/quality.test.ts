import { describe, expect, it } from 'vitest'
import type { PageAnalysis } from '@/pdf/analyzePage'
import { rasterWarning } from '@/pdf/quality'

function analysis(kind: PageAnalysis['kind'], rasterDpi: number | null): PageAnalysis {
  return { kind, rasterDpi, images: [], imageCoverage: 1, largestImageCoverage: 1, pathOpCount: 0 }
}

describe('rasterWarning', () => {
  it('returns null for vector maps', () => {
    expect(rasterWarning(analysis('vector', null), 4000, 3000)).toBeNull()
  })

  it('cautions for a sharp raster at its own scale', () => {
    const w = rasterWarning(analysis('raster', 600), 4000, 4000)
    expect(w).toEqual({ severity: 'caution', dpiAtTarget: 600, enlarged: false })
  })

  it('is strong for low-DPI rasters', () => {
    expect(rasterWarning(analysis('raster', 150), 4000, 4000)?.severity).toBe('strong')
  })

  it('is strong and lowers DPI when enlarged', () => {
    const w = rasterWarning(analysis('raster', 600), 4000, 3000)
    expect(w?.severity).toBe('strong')
    expect(w?.enlarged).toBe(true)
    expect(w?.dpiAtTarget).toBeCloseTo(450)
  })

  it('raises DPI when reduced', () => {
    expect(rasterWarning(analysis('raster', 300), 4000, 5000)?.dpiAtTarget).toBeCloseTo(375)
  })
})
