import { useState } from 'react'
import { ScaleField } from '@/components/ScaleField'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatScale } from '@/geo/scale'
import { useMapStore } from '@/state/store'

/** Asks the user to confirm the original scale after a file is opened, suggesting detected scales. */
export function ScalePrompt() {
  const open = useMapStore((s) => s.scalePromptOpen)
  const fileName = useMapStore((s) => s.fileName)
  // Remount per file so the form starts from that file's suggestion.
  return open ? <ScalePromptDialog key={fileName} /> : null
}

function ScalePromptDialog() {
  const candidates = useMapStore((s) => s.scaleCandidates)
  const originalScale = useMapStore((s) => s.originalScale)
  const setOriginalScale = useMapStore((s) => s.setOriginalScale)
  const close = useMapStore((s) => s.closeScalePrompt)

  const best = candidates[0]
  const [scale, setScale] = useState(best?.scale ?? originalScale)
  // Bumped when a suggestion is picked, so the field resets its custom-input state.
  const [fieldKey, setFieldKey] = useState(0)

  const confirm = () => {
    setOriginalScale(scale)
    close()
  }

  let description: string
  if (!best) {
    description = "No scale was found on the map. Choose the scale the PDF is at when printed at 100 %."
  } else if (best.source === 'text') {
    description = `Found “${best.match}” on the map. Check that this is the scale the PDF is at when printed at 100 %.`
  } else {
    description = `The file name suggests ${formatScale(best.scale)}. Check that this is the scale the PDF is at when printed at 100 %.`
  }

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{best ? 'Confirm map scale' : 'Choose map scale'}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {candidates.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            Also found:
            {candidates.map((c) => (
              <Button
                key={c.scale}
                size="xs"
                variant={c.scale === scale ? 'secondary' : 'outline'}
                onClick={() => {
                  setScale(c.scale)
                  setFieldKey((k) => k + 1)
                }}
              >
                {formatScale(c.scale)}
              </Button>
            ))}
          </div>
        )}

        <ScaleField
          key={fieldKey}
          label="Original scale"
          help="You can change this later in the sidebar."
          value={scale}
          onChange={(s) => s != null && setScale(s)}
        />

        <DialogFooter>
          {scale !== originalScale && (
            <Button variant="outline" onClick={close}>
              Keep {formatScale(originalScale)}
            </Button>
          )}
          <Button onClick={confirm}>Use {formatScale(scale)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
