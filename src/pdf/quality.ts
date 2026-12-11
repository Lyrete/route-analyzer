import { enlargement } from '@/geo/scale'
import type { PageAnalysis } from './analyzePage'

/** Below this resolution at the working scale, a raster map is noticeably soft. */
export const SHARP_DPI = 300

export interface QualityWarning {
  severity: 'caution' | 'strong'
  /** Effective DPI of the raster image at the target scale, if known. */
  dpiAtTarget: number | null
  enlarged: boolean
}

/** Returns a warning for maps that contain raster images, or null for vector maps. */
export function rasterWarning(
  analysis: PageAnalysis,
  originalScale: number,
  targetScale: number,
): QualityWarning | null {
  if (analysis.kind === 'vector') return null
  const factor = enlargement(originalScale, targetScale)
  const dpiAtTarget = analysis.rasterDpi != null ? analysis.rasterDpi / factor : null
  const enlarged = factor > 1
  const strong = enlarged || (dpiAtTarget != null && dpiAtTarget < SHARP_DPI)
  return { severity: strong ? 'strong' : 'caution', dpiAtTarget, enlarged }
}
