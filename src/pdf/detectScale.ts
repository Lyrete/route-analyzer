import type { PDFPageProxy } from 'pdfjs-dist'
import { SCALE_PRESETS } from '@/geo/scale'

export interface ScaleCandidate {
  scale: number
  source: 'text' | 'filename'
  /** How many times it appeared. */
  count: number
  /** The text that matched, e.g. "1:4 000". */
  match: string
}

const MIN_SCALE = 500
const MAX_SCALE = 100000

/**
 * "1:4000", "1 : 4 000", "1:4.000", "1:4,000", "1∶4000" (ratio sign).
 * Not "1/4000": too easily confused with dates such as 1/2026.
 */
const TEXT_PATTERN = /(?<![\d.,])1\s*[:∶]\s*(\d{1,3}(?:[ .,'   ]\d{3})+|\d{3,6})(?!\d)/g

/** File names: "map_1-4000.pdf", "sprint 1_4000", "1:4000". */
const FILENAME_PATTERN = /(?<!\d)1[-_:](\d{3,6})(?!\d)/g

function collect(text: string, pattern: RegExp, source: ScaleCandidate['source']): ScaleCandidate[] {
  const found = new Map<number, ScaleCandidate>()
  for (const m of text.matchAll(pattern)) {
    const scale = Number(m[1].replace(/\D/g, ''))
    if (scale < MIN_SCALE || scale > MAX_SCALE) continue
    const existing = found.get(scale)
    if (existing) existing.count++
    else found.set(scale, { scale, source, count: 1, match: m[0].trim() })
  }
  return [...found.values()]
}

const isPreset = (scale: number) => (SCALE_PRESETS as readonly number[]).includes(scale)

/**
 * Finds map scales written in the page text (preferred) or the file name.
 * Best guess first: text before file name, then most frequent, then common scales.
 */
export function detectScale(pageText: string, fileName = ''): ScaleCandidate[] {
  const text = collect(pageText, TEXT_PATTERN, 'text')
  const fromName = collect(fileName, FILENAME_PATTERN, 'filename').filter(
    (c) => !text.some((t) => t.scale === c.scale),
  )
  const rank = (c: ScaleCandidate) => (c.source === 'text' ? 0 : 1)
  return [...text, ...fromName].sort(
    (a, b) => rank(a) - rank(b) || b.count - a.count || Number(isPreset(b.scale)) - Number(isPreset(a.scale)),
  )
}

/** Joins the page's text items; items are separated by spaces so split runs like "1:" "4000" still match. */
export async function getPageText(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent()
  return content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
}
