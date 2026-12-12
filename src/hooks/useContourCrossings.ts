import { useEffect } from 'react'
import { crossingsKey, requestCrossings, useContourStore } from '@/state/contours'
import { selectStandard, useMapStore } from '@/state/store'
import type { ContourCrossings } from '@/pdf/sampleRoute'

/** Waits for edits (e.g. dragging a control) to settle before rendering the map again. */
const DEBOUNCE_MS = 300

export type CrossingsResult = ContourCrossings | 'pending' | 'failed' | undefined

/** Contour crossings of route paths (full paths, control to control), by route id. */
export function useContourCrossings(paths: { id: string; path: number[][] }[]): Record<string, CrossingsResult> {
  const page = useMapStore((s) => s.page)
  const pageSizeMm = useMapStore((s) => s.pageSizeMm)
  const standard = useMapStore(selectStandard)
  const originalScale = useMapStore((s) => s.originalScale)
  const results = useContourStore((s) => s.results)

  const keys = page ? paths.map((p) => crossingsKey({ page, standard, originalScale }, p.path)) : []
  const signature = keys.join('\n')

  useEffect(() => {
    if (!page || !pageSizeMm) return
    const timer = setTimeout(() => {
      for (const p of paths) requestCrossings({ page, pageSizeMm, standard, originalScale }, p.path)
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
    // `signature` covers the paths.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSizeMm, standard, originalScale, signature])

  return Object.fromEntries(paths.map((p, i) => [p.id, results[keys[i]] ?? 'pending']))
}
