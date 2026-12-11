import { OPS } from 'pdfjs-dist'
import { describe, expect, it } from 'vitest'
import { type Box, classifyOperatorList } from '@/pdf/analyzePage'

// A4 portrait in points.
const A4: Box = [0, 0, 595.28, 841.89]

type Op = [number, unknown[] | null]

function run(ops: Op[], box: Box = A4) {
  return classifyOperatorList(
    ops.map((o) => o[0]),
    ops.map((o) => o[1]),
    box,
  )
}

const path: Op = [OPS.constructPath, [0, [], null]]

describe('classifyOperatorList', () => {
  it('classifies a page of paths as vector', () => {
    const result = run([path, path, path])
    expect(result.kind).toBe('vector')
    expect(result.images).toHaveLength(0)
    expect(result.pathOpCount).toBe(3)
  })

  it('classifies a full-page image as raster and computes its DPI', () => {
    // 150 dpi A4 image: 1240 × 1754 px drawn at 595.28 × 841.89 pt.
    const result = run([
      [OPS.save, null],
      [OPS.transform, [595.28, 0, 0, 841.89, 0, 0]],
      [OPS.paintImageXObject, ['img_1', 1240, 1754]],
      [OPS.restore, null],
      path,
    ])
    expect(result.kind).toBe('raster')
    expect(result.largestImageCoverage).toBeCloseTo(1)
    expect(result.rasterDpi).toBeCloseTo(150, 0)
  })

  it('tracks nested transforms and restores', () => {
    const result = run([
      [OPS.save, null],
      [OPS.transform, [2, 0, 0, 2, 0, 0]],
      [OPS.save, null],
      [OPS.transform, [100, 0, 0, 100, 10, 10]],
      [OPS.paintImageXObject, ['img_1', 200, 200]],
      [OPS.restore, null],
      [OPS.restore, null],
      // Back to identity: a 1×1 pt image.
      [OPS.paintImageXObject, ['img_2', 10, 10]],
    ])
    const [big, tiny] = result.images
    expect(big.bbox).toEqual([20, 20, 220, 220])
    expect(big.dpi).toBeCloseTo(72) // 200 px over 200 pt
    expect(tiny.bbox).toEqual([0, 0, 1, 1])
  })

  it('applies form XObject matrices', () => {
    const result = run([
      [OPS.paintFormXObjectBegin, [[1, 0, 0, 1, 100, 100], [0, 0, 500, 500]]],
      [OPS.transform, [200, 0, 0, 200, 0, 0]],
      [OPS.paintInlineImageXObject, [{ width: 400, height: 400 }]],
      [OPS.paintFormXObjectEnd, null],
      [OPS.paintImageXObject, ['img_2', 10, 10]],
    ])
    expect(result.images[0].bbox).toEqual([100, 100, 300, 300])
    expect(result.images[0].dpi).toBeCloseTo(144)
    expect(result.images[1].bbox).toEqual([0, 0, 1, 1])
  })

  it('classifies medium-sized images as mixed', () => {
    // ~20% of the page.
    const result = run([
      [OPS.save, null],
      [OPS.transform, [300, 0, 0, 335, 0, 0]],
      [OPS.paintImageXObject, ['logo', 600, 670]],
      [OPS.restore, null],
      path,
    ])
    expect(result.kind).toBe('mixed')
  })

  it('ignores tiny images such as logos', () => {
    const result = run([
      [OPS.save, null],
      [OPS.transform, [40, 0, 0, 40, 10, 10]],
      [OPS.paintImageXObject, ['logo', 100, 100]],
      [OPS.restore, null],
      path,
    ])
    expect(result.kind).toBe('vector')
  })

  it('clips images to the page', () => {
    const result = run([
      [OPS.transform, [2000, 0, 0, 2000, -500, -500]],
      [OPS.paintImageXObject, ['img', 4000, 4000]],
    ])
    expect(result.images[0].bbox).toEqual(A4)
    expect(result.kind).toBe('raster')
  })
})
