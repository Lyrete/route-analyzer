import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { MM_PER_PT } from '@/geo/scale'
import { imagePdf } from '@/share/imagePdf'

describe('imagePdf', () => {
  it('makes a page of the original size with one image over the crop', async () => {
    // Not a real JPEG: the structure is what's checked, not the decoded pixels.
    const blob = imagePdf(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), [4, 3], [210, 297], [10, 20, 50, 50])
    const doc = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise
    expect(doc.numPages).toBe(1)
    const page = await doc.getPage(1)
    const [, , w, h] = page.view
    expect(w * MM_PER_PT).toBeCloseTo(210, 1)
    expect(h * MM_PER_PT).toBeCloseTo(297, 1)
    const ops = await page.getOperatorList()
    const transform = ops.argsArray[ops.fnArray.indexOf(OPS.transform)] as number[]
    expect(transform.map((n) => n * MM_PER_PT)).toEqual([40, 0, 0, 30, 10, 20].map((n) => expect.closeTo(n, 1)))
  })
})
