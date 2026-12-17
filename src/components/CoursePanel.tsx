import { XIcon } from 'lucide-react'
import { ShareDialog } from '@/components/ShareDialog'
import { Button } from '@/components/ui/button'
import { controlLabel } from '@/geo/course'
import { useMapStore } from '@/state/store'

export function CoursePanel() {
  const tool = useMapStore((s) => s.tool)
  const controls = useMapStore((s) => s.controls)
  const removeControl = useMapStore((s) => s.removeControl)
  const clearCourse = useMapStore((s) => s.clearCourse)
  const viewOnly = useMapStore((s) => s.viewOnly)

  let hint: string
  if (viewOnly) hint = 'Shared course: pick a leg below to see its routes.'
  else if (tool !== 'course') hint = 'Choose Course in the toolbar to place a course.'
  else if (controls.length === 0) hint = 'Click the map to place the start.'
  else hint = 'Click to add controls in order; the last one is the finish. Drag controls to move them.'

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Course</h2>
        {controls.length > 0 && !viewOnly && (
          <div className="flex items-center gap-1">
            <ShareDialog />
            <Button size="xs" variant="ghost" onClick={clearCourse}>
              Clear
            </Button>
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">{hint}</p>

      {controls.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {controls.map((c, i) => {
            const label = controlLabel(i, controls.length)
            return (
              <li key={c.id} className="flex items-center gap-0.5 rounded-md border py-0.5 pr-0.5 pl-2 text-xs font-medium tabular-nums">
                {label}
                {!viewOnly && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Remove control ${label}`}
                  onClick={() => removeControl(c.id)}
                >
                  <XIcon />
                </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
