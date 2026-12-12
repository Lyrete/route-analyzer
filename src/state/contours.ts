import type { PDFPageProxy } from 'pdfjs-dist'
import { create } from 'zustand'
import type { MapStandard } from '@/geo/standards'
import { type ContourCrossings, contourCrossings } from '@/pdf/sampleRoute'

/**
 * Contour crossings of route paths, computed on demand and cached by page and path.
 * Kept out of the main store: derived data, not part of undo or saved sessions.
 */
interface ContourState {
  results: Record<string, ContourCrossings | 'pending' | 'failed'>
}

export const useContourStore = create<ContourState>()(() => ({ results: {} }))

const pageIds = new WeakMap<PDFPageProxy, number>()
let pageCounter = 0

/** What the crossings depend on besides the path. */
export interface SamplingContext {
  page: PDFPageProxy
  pageSizeMm: [number, number]
  standard: MapStandard
  originalScale: number
}

/** Cache key of a route path in a sampling context. */
export function crossingsKey(ctx: Pick<SamplingContext, 'page' | 'standard' | 'originalScale'>, path: number[][]): string {
  let id = pageIds.get(ctx.page)
  if (id === undefined) pageIds.set(ctx.page, (id = ++pageCounter))
  return `${id}|${ctx.standard.id}|${ctx.originalScale}|${path.map((p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`).join(';')}`
}

/** One render at a time, so many routes don't render the map at once. */
let queue: Promise<unknown> = Promise.resolve()

/** Starts computing the crossings of `path` unless they are known or on the way. */
export function requestCrossings(ctx: SamplingContext, path: number[][]) {
  const key = crossingsKey(ctx, path)
  if (useContourStore.getState().results[key]) return
  const set = (value: ContourState['results'][string]) =>
    useContourStore.setState((s) => ({ results: { ...s.results, [key]: value } }))
  set('pending')
  queue = queue.then(() =>
    contourCrossings(ctx.page, ctx.pageSizeMm, path, ctx.standard, ctx.originalScale).then(set, (e: unknown) => {
      console.warn('Contour sampling failed', e)
      set('failed')
    }),
  )
}
