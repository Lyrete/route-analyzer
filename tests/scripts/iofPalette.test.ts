import { describe, expect, it } from 'vitest'
import generated from '@/geo/iofPalette.generated.json'
import { convertWithPdfjs, generateIofPalette } from '../../scripts/iofPalette.ts'

describe('IOF palette', () => {
  it('converts CMYK the way pdf.js renders it', async () => {
    const hex = (rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`
    const rgb = await convertWithPdfjs([
      [80, 0, 100, 0], // green 100 %
      [25, 75, 100, 0], // brown 100 %
      [0, 0, 0, 100], // black 100 %
    ])
    expect(rgb.map(hex)).toEqual(['#36b64b', '#ce5a24', '#2c2e35'])
  })

  it('is up to date (otherwise run `bun run gen:palette`)', async () => {
    expect(generated).toEqual(await generateIofPalette())
  })
})
