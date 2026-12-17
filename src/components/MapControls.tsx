import { FocusIcon, Redo2Icon, Undo2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Toggle } from '@/components/ui/toggle'
import { Tip } from '@/components/Tip'
import { REDO_SHORTCUT, UNDO_SHORTCUT } from '@/hooks/useUndoRedoShortcuts'
import { selectLegEnd, selectLegStart, useMapStore } from '@/state/store'

/** Floating buttons at the bottom right of the map: leg focus, undo and redo. */
export function MapControls() {
  const page = useMapStore((s) => s.page)
  const canUndo = useMapStore((s) => s.past.length > 0)
  const canRedo = useMapStore((s) => s.future.length > 0)
  const hasLeg = useMapStore((s) => selectLegStart(s) != null && selectLegEnd(s) != null)
  const legFocused = useMapStore((s) => s.legFocused)
  const setLegFocused = useMapStore((s) => s.setLegFocused)
  const undo = useMapStore((s) => s.undo)
  const redo = useMapStore((s) => s.redo)

  if (!page) return null

  return (
    <div className="absolute right-3 bottom-3 flex items-center gap-1 rounded-lg border bg-background/95 p-1 shadow-sm">
      <Tip side="top" label={legFocused ? 'Back to previous view' : 'Focus the leg (start at the bottom, finish at the top)'}>
        {/* Wrapper keeps the tooltip working while the toggle is disabled. */}
        <span>
          <Toggle
            size="sm"
            aria-label="Focus leg"
            pressed={legFocused}
            disabled={!hasLeg}
            onPressedChange={setLegFocused}
          >
            <FocusIcon />
            Focus leg
          </Toggle>
        </span>
      </Tip>
      <div className="mx-0.5 h-5 w-px bg-border" />
      <Tip side="top" label={`Undo (${UNDO_SHORTCUT})`}>
        <span>
          <Button size="icon-sm" variant="ghost" aria-label="Undo" disabled={!canUndo} onClick={undo}>
            <Undo2Icon />
          </Button>
        </span>
      </Tip>
      <Tip side="top" label={`Redo (${REDO_SHORTCUT})`}>
        <span>
          <Button size="icon-sm" variant="ghost" aria-label="Redo" disabled={!canRedo} onClick={redo}>
            <Redo2Icon />
          </Button>
        </span>
      </Tip>
    </div>
  )
}
