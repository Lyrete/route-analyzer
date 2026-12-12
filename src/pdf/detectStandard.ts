import type { PDFPageProxy } from 'pdfjs-dist'
import { colourDistance, labOf } from '@/geo/colour'
import { ALL_COLOURS, type ColourGroup, type ColourShares } from '@/geo/standards'
import { renderRegion } from './renderRegion'

/** Coarse is enough for colour shares: A4 is ~420 × 600 px. */
const PX_PER_MM = 2
/** Pixels farther than this (CIEDE2000) from every palette colour are `other` (photos, logos, text). */
const MAX_DELTA_E = 11

const entries = ALL_COLOURS.map((c) => ({ lab: labOf(...c.rgb), group: c.group }))

/** Nearest palette group of a colour, or `other`. */
export function colourGroup(r: number, g: number, b: number): ColourGroup | 'other' {
  const lab = labOf(r, g, b)
  let best: ColourGroup | 'other' = 'other'
  let bestD = MAX_DELTA_E
  for (const e of entries) {
    const d = colourDistance(lab, e.lab)
    if (d <= bestD) {
      bestD = d
      best = e.group
    }
  }
  return best
}

/** Shares of the page's pixels in each colour group (for recognising the map standard). */
export async function pageColourShares(page: PDFPageProxy, pageSizeMm: [number, number]): Promise<ColourShares> {
  const [w, h] = pageSizeMm
  const { image } = await renderRegion(page, pageSizeMm, [0, 0, w, h], 1 / PX_PER_MM, 1).promise
  const data = image.getContext('2d')!.getImageData(0, 0, image.width, image.height).data
  const groupOf = new Map<number, ColourGroup | 'other'>()
  const counts: ColourShares = {}
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
    let group = groupOf.get(key)
    if (group === undefined) groupOf.set(key, (group = colourGroup(data[i], data[i + 1], data[i + 2])))
    counts[group] = (counts[group] ?? 0) + 1
    total++
  }
  const shares: ColourShares = {}
  for (const [group, n] of Object.entries(counts) as [ColourGroup | 'other', number][]) shares[group] = n / total
  return shares
}
