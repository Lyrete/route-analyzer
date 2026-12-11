import type View from 'ol/View.js'

export interface ViewSnapshot {
  center: number[]
  resolution: number
  rotation: number
}

/** The map's current view, for styles that depend on its rotation and for dev reloads. */
let currentView: View | null = null
/**
 * View to show instead of fitting `page` (after a dev map rebuild). Tied to the page rather
 * than consumed on first use, since StrictMode runs the page effect twice in dev.
 */
let pending: { view: ViewSnapshot; page: unknown } | null = null

export const setCurrentView = (view: View) => {
  currentView = view
}
export const getCurrentView = () => currentView

export function snapshotCurrentView(): ViewSnapshot | null {
  const center = currentView?.getCenter()
  const resolution = currentView?.getResolution()
  if (!currentView || !center || resolution == null) return null
  return { center, resolution, rotation: currentView.getRotation() }
}

export const setPendingView = (view: ViewSnapshot | null, page: unknown) => {
  pending = view ? { view, page } : null
}
export function pendingViewFor(page: unknown): ViewSnapshot | null {
  if (pending && pending.page !== page) pending = null
  return pending?.view ?? null
}
