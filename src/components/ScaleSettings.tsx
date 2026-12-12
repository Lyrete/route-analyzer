import { useId } from 'react'
import { ScaleField } from '@/components/ScaleField'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { MAP_STANDARD_IDS, MAP_STANDARDS, type MapStandardId, type StandardSource } from '@/geo/standards'
import { useMapStore } from '@/state/store'

const SOURCE_HELP: Record<StandardSource, string> = {
  text: 'Detected from the map text.',
  colours: 'Recognised from the map colours',
  scale: 'Guessed from the scale.',
  user: 'Sets symbol sizes, contour colours and the default contour interval.',
}

export function ScaleSettings() {
  const originalScale = useMapStore((s) => s.originalScale)
  const targetScale = useMapStore((s) => s.targetScale)
  const setOriginalScale = useMapStore((s) => s.setOriginalScale)
  const setTargetScale = useMapStore((s) => s.setTargetScale)

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-sm font-semibold">Scale</h2>
      <ScaleField
        label="Original scale"
        help="The scale of the PDF when printed at 100 %."
        value={originalScale}
        onChange={(s) => s != null && setOriginalScale(s)}
      />
      <ScaleField
        label="Target scale"
        help="The scale to design or print at. Ground distances don't change."
        value={targetScale}
        onChange={setTargetScale}
        sameLabel="Same as original"
      />
      <MapStandardField />
    </section>
  )
}

function MapStandardField() {
  const id = useId()
  const mapStandard = useMapStore((s) => s.mapStandard)
  const source = useMapStore((s) => s.mapStandardSource)
  const evidence = useMapStore((s) => s.mapStandardEvidence)
  const setMapStandard = useMapStore((s) => s.setMapStandard)

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Map standard</Label>
      <Select value={mapStandard} onValueChange={(v) => setMapStandard(v as MapStandardId)}>
        <SelectTrigger id={id} className="w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MAP_STANDARD_IDS.map((s) => (
            <SelectItem key={s} value={s}>
              {MAP_STANDARDS[s].name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">{source === 'colours' ? `${SOURCE_HELP.colours}${evidence ? `: ${evidence}` : ''}.` : SOURCE_HELP[source]}
      </p>
    </div>
  )
}
