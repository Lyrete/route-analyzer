import type OlMap from 'ol/Map.js'

export interface PointerTracker {
  /** Whether the pointer is currently over the map. */
  isOnMap: () => boolean
  dispose: () => void
}

/**
 * Tracks whether the pointer is over the map, so tools can hide hover previews
 * (cursor markers, rubber-band lines) when it moves to the sidebar or out of the window.
 */
export function trackPointerOnMap(map: OlMap, onChange: (onMap: boolean) => void): PointerTracker {
  const viewport = map.getViewport()!
  let onMap = false
  const set = (value: boolean) => {
    if (value === onMap) return
    onMap = value
    onChange(value)
  }
  const enter = () => set(true)
  const leave = () => set(false)

  viewport.addEventListener('pointerenter', enter)
  // Also catches a pointer that was already over the map when tracking started.
  viewport.addEventListener('pointermove', enter)
  viewport.addEventListener('pointerleave', leave)
  // Switching windows / tabs doesn't fire pointerleave.
  window.addEventListener('blur', leave)

  return {
    isOnMap: () => onMap,
    dispose: () => {
      viewport.removeEventListener('pointerenter', enter)
      viewport.removeEventListener('pointermove', enter)
      viewport.removeEventListener('pointerleave', leave)
      window.removeEventListener('blur', leave)
    },
  }
}
