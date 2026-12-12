/**
 * Screen colours of the IOF map colours, as pdf.js renders them. pdf.js converts CMYK with its
 * own colour model (not the textbook formula), and the app classifies pdf.js-rendered pixels,
 * so the palette must come from pdf.js itself. Its conversion isn't exported, but parsing
 * `c m y k k` turns the operation into `setFillRGBColor` with the converted colour: the
 * colours are read from a tiny generated PDF's operator list.
 */
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { IOF_CMYK, type IofColourId } from '../src/geo/iofColours.ts'

type Cmyk = readonly [number, number, number, number]
type Rgb = [number, number, number]

/** A one-page PDF filling a 1 pt square with each colour, in order. */
export function buildSwatchPdf(colours: readonly Cmyk[]): Uint8Array {
  const content = colours.map((c, i) => `${c.map((v) => v / 100).join(' ')} k ${i} 0 1 1 re f`).join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${Math.max(1, colours.length)} 1] /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new TextEncoder().encode(pdf)
}

/** The RGB pdf.js renders for each CMYK colour (percentages). */
export async function convertWithPdfjs(colours: readonly Cmyk[]): Promise<Rgb[]> {
  const doc = await getDocument({ data: buildSwatchPdf(colours) }).promise
  try {
    const ops = await (await doc.getPage(1)).getOperatorList()
    const hexes = [...ops.fnArray].flatMap((fn, i) => (fn === OPS.setFillRGBColor ? [ops.argsArray[i][0] as string] : []))
    if (hexes.length !== colours.length) {
      throw new Error(`pdf.js returned ${hexes.length} fill colours for ${colours.length} swatches`)
    }
    return hexes.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb)
  } finally {
    await doc.loadingTask.destroy()
  }
}

/** Every IOF colour (`IOF_CMYK`) as pdf.js renders it. */
export async function generateIofPalette(): Promise<Record<IofColourId, Rgb>> {
  const ids = Object.keys(IOF_CMYK) as IofColourId[]
  const rgb = await convertWithPdfjs(ids.map((id) => IOF_CMYK[id]))
  return Object.fromEntries(ids.map((id, i) => [id, rgb[i]])) as Record<IofColourId, Rgb>
}
