import { useEffect } from 'react'
import { useMapStore } from '@/state/store'

export const IS_MAC = /mac|iphone|ipad/i.test(
  (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform,
)

/** Shortcut labels for tooltips. */
export const UNDO_SHORTCUT = IS_MAC ? '⌘Z' : 'Ctrl+Z'
export const REDO_SHORTCUT = IS_MAC ? '⇧⌘Z' : 'Ctrl+Shift+Z'

/** ⌘Z / ⇧⌘Z on macOS, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y elsewhere. Text fields keep their own undo. */
export function useUndoRedoShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
      if (!mod || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      const key = e.key.toLowerCase()
      const { undo, redo } = useMapStore.getState()
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (key === 'y' && !IS_MAC && !e.shiftKey) {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
