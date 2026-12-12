import { enlargement } from './scale'

/**
 * Course overprint symbol sizes in millimetres on the printed map (ISSprOM 2019).
 * They are fixed on paper, so on the PDF page they depend on the print (target) scale.
 */
export const OVERPRINT = {
  /** Control circle diameter (symbol 703). */
  controlDiameter: 5.0,
  /** Line width of circles and leg lines. */
  lineWidth: 0.35,
  /** Start triangle side (symbol 701). */
  startSide: 7.0,
  /** Finish: two concentric circles (symbol 706). */
  finishInnerDiameter: 5.0,
  finishOuterDiameter: 7.0,
  /** Control number height (symbol 704). */
  numberHeight: 4.0,
} as const

/** Overprint purple. */
export const OVERPRINT_COLOR = '#a626ff'

/**
 * Size on the PDF page (page mm at the original scale) of a symbol that is `printMm`
 * on a map printed at `targetScale`.
 */
export function symbolOnPage(printMm: number, originalScale: number, targetScale: number): number {
  return printMm / enlargement(originalScale, targetScale)
}
