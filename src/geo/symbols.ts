import { type MapStandard, symbolEnlargement } from './standards'

/** Overprint purple. */
export const OVERPRINT_COLOR = '#a626ff'

/** Route colours: distinct from the overprint purple and the measuring tool's rose. */
export const ROUTE_COLORS = ['#2563eb', '#ea580c', '#16a34a', '#0891b2', '#ca8a04', '#7c3aed', '#92400e', '#475569']

export type OverprintSizes = ReturnType<typeof overprintOnPage>

/**
 * Course overprint sizes in page mm. Symbols are enlarged with the map (see
 * `symbolEnlargement`), so on the PDF page they only depend on its own scale.
 */
export function overprintOnPage(standard: MapStandard, originalScale: number) {
  const o = standard.overprint
  const onPage = (mm: number) => mm * symbolEnlargement(standard, originalScale)
  return {
    /** Control circle radius. */
    radius: onPage(o.controlDiameter / 2),
    lineWidth: onPage(o.lineWidth),
    /** Distance from the start triangle's centre to its corners. */
    startRadius: onPage(o.startSide / Math.sqrt(3)),
    finishInner: onPage(o.finishInnerDiameter / 2),
    finishOuter: onPage(o.finishOuterDiameter / 2),
    numberHeight: onPage(o.numberHeight),
  }
}
