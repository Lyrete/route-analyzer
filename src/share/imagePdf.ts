import { MM_PER_PT } from '@/geo/scale'
import type { ExtentMm } from '@/pdf/renderRegion'

const fmt = (n: number) => String(Math.round(n * 1000) / 1000)

/**
 * A one-page PDF of `pageSizeMm` with a JPEG drawn over `crop` (page mm, y up), so a shared
 * map image opens like any map PDF and keeps the original page coordinates.
 */
export function imagePdf(
  jpeg: Uint8Array,
  [widthPx, heightPx]: [number, number],
  pageSizeMm: [number, number],
  crop: ExtentMm,
): Blob {
  const pt = (mm: number) => fmt(mm / MM_PER_PT)
  const content =
    `q ${pt(crop[2] - crop[0])} 0 0 ${pt(crop[3] - crop[1])} ${pt(crop[0])} ${pt(crop[1])} cm /Im0 Do Q`
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const add = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    parts.push(bytes)
    length += bytes.length
  }
  const object = (body: string | Uint8Array[]) => {
    offsets.push(length)
    add(`${offsets.length} 0 obj\n`)
    if (typeof body === 'string') add(body)
    else body.forEach(add)
    add('\nendobj\n')
  }

  add('%PDF-1.4\n')
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(pageSizeMm[0])} ${pt(pageSizeMm[1])}] ` +
      '/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>',
  )
  object([
    encoder.encode(
      `<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB ` +
        `/BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    ),
    jpeg,
    encoder.encode('\nendstream'),
  ])
  object(`<< /Length ${encoder.encode(content).length} >>\nstream\n${content}\nendstream`)

  const xref = length
  add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`)
  for (const o of offsets) add(`${String(o).padStart(10, '0')} 00000 n \n`)
  add(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}
