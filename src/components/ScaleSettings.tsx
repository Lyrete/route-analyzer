import { ScaleField } from '@/components/ScaleField'
import { useMapStore } from '@/state/store'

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
    </section>
  )
}
