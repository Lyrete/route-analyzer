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
  const remembered = useMapStore((s) => s.rememberedScale)
  const originalScale = useMapStore((s) => s.originalScale)
  const setOriginalScale = useMapStore((s) => s.setOriginalScale)
  const close = useMapStore((s) => s.closeScalePrompt)

  // A scale found on the map wins; otherwise the one chosen for this map last time.
  const best = candidates[0]
  const initial = best?.scale ?? remembered ?? originalScale
  const [scale, setScale] = useState(initial)
  // Bumped when a suggestion is picked, so the field resets its custom-input state.
  const [fieldKey, setFieldKey] = useState(0)

  const options = candidates.map((c) => ({ scale: c.scale, lastUsed: false }))
  if (remembered != null && !candidates.some((c) => c.scale === remembered)) {
    options.push({ scale: remembered, lastUsed: true })
  }

  const confirm = () => {
    setOriginalScale(scale)
    close()
  }
  const keep = () => {
    // Keeping is a choice too: remember it for this map.
    setOriginalScale(originalScale)
    close()
  }

  const lastTime = remembered != null ? `You used ${formatScale(remembered)} for this map last time.` : null
  const check = 'Check that this is the scale the PDF is at when printed at 100 %.'
  let description: string
  if (!best) {
    description = lastTime
      ? `${lastTime} ${check}`
      : 'No scale was found on the map. Choose the scale the PDF is at when printed at 100 %.'
  } else {
    const found =
      best.source === 'text'
        ? `Found “${best.match}” on the map.`
        : `The file name suggests ${formatScale(best.scale)}.`
    description = [found, remembered != null && remembered !== best.scale ? lastTime : null, check]
      .filter(Boolean)
      .join(' ')
  }

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{best || remembered != null ? 'Confirm map scale' : 'Choose map scale'}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {(options.length > 1 || options.some((o) => o.scale !== initial)) && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            Suggestions:
            {options.map((o) => (
              <Button
                key={o.scale}
                size="xs"
                variant={o.scale === scale ? 'secondary' : 'outline'}
                onClick={() => {
                  setScale(o.scale)
                  setFieldKey((k) => k + 1)
                }}
              >
                {formatScale(o.scale)}
                {o.lastUsed && ' (last used)'}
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
            <Button variant="outline" onClick={keep}>
              Keep {formatScale(originalScale)}
            </Button>
          )}
          <Button onClick={confirm}>Use {formatScale(scale)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
