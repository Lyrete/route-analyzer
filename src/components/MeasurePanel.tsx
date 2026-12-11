import { XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatDistance, formatScale, groundToMm, lineLength, mmToGround } from '@/geo/scale'
import { selectTargetScale, useMapStore } from '@/state/store'

export function MeasurePanel() {
  const measurements = useMapStore((s) => s.measurements)
  const originalScale = useMapStore((s) => s.originalScale)
  const targetScale = useMapStore(selectTargetScale)
  const tool = useMapStore((s) => s.tool)
  const removeMeasurement = useMapStore((s) => s.removeMeasurement)
  const clearMeasurements = useMapStore((s) => s.clearMeasurements)

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Measurements</h2>
        {measurements.length > 0 && (
          <Button size="xs" variant="ghost" onClick={clearMeasurements}>
            Clear
          </Button>
        )}
      </div>

      {measurements.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {tool === 'measure'
            ? 'Click on the map to add points, double-click to finish. Esc cancels, Backspace removes the last point.'
            : 'Choose Measure in the toolbar to measure distances.'}
        </p>
      ) : (
        <ol className="grid gap-1 text-sm">
          {measurements.map((m, i) => {
            const metres = mmToGround(lineLength(m.coords), originalScale)
            return (
              <li key={m.id} className="flex items-center gap-2">
                <span className="w-5 text-muted-foreground">{i + 1}.</span>
                <span className="font-medium tabular-nums">{formatDistance(metres)}</span>
                <span className="flex-1 text-xs text-muted-foreground tabular-nums">
                  {groundToMm(metres, targetScale).toFixed(1)} mm at {formatScale(targetScale)}
                </span>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Remove measurement ${i + 1}`}
                  onClick={() => removeMeasurement(m.id)}
                >
                  <XIcon />
                </Button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
