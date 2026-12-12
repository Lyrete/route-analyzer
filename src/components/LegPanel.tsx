import { XIcon } from 'lucide-react'
import { useMemo } from 'react'
import { LegExportDialog } from '@/components/LegExportDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { courseLegs } from '@/geo/course'
import { compareRoutes } from '@/geo/leg'
import { formatDistance } from '@/geo/scale'
import { type LegSelection, legRoutes, selectLegEnd, selectLegStart, useMapStore } from '@/state/store'

const FREE = 'free'
const legValue = (sel: LegSelection) => (sel.kind === 'free' ? FREE : `${sel.startId}:${sel.endId}`)

const pct = (ratio: number) => `${Math.round(ratio * 100)} %`

export function LegPanel() {
  const tool = useMapStore((s) => s.tool)
  const start = useMapStore(selectLegStart)
  const end = useMapStore(selectLegEnd)
  const controls = useMapStore((s) => s.controls)
  const freeLeg = useMapStore((s) => s.freeLeg)
  const selectedLeg = useMapStore((s) => s.selectedLeg)
  const allRoutes = useMapStore((s) => s.routes)
  const selectLeg = useMapStore((s) => s.selectLeg)
  const routes = useMemo(
    () => legRoutes({ controls, freeLeg, selectedLeg, routes: allRoutes }),
    [controls, freeLeg, selectedLeg, allRoutes],
  )
  const legs = useMemo(() => courseLegs(controls), [controls])
  const free = selectedLeg.kind === 'free'
  const originalScale = useMapStore((s) => s.originalScale)
  const hoveredRouteId = useMapStore((s) => s.hoveredRouteId)
  const renameRoute = useMapStore((s) => s.renameRoute)
  const checkpoint = useMapStore((s) => s.checkpoint)
  const removeRoute = useMapStore((s) => s.removeRoute)
  const setHoveredRoute = useMapStore((s) => s.setHoveredRoute)
  const clearLeg = useMapStore((s) => s.clearLeg)

  const comparison = useMemo(
    () => (start && end ? compareRoutes(routes, start, end, originalScale) : null),
    [routes, start, end, originalScale],
  )

  let hint: string
  if (tool !== 'leg') hint = 'Choose Leg in the toolbar to compare route choices between two controls.'
  else if (!start) hint = 'Click the map to place the start control.'
  else if (!end) hint = 'Click the map to place the end control.'
  else
    hint =
      'Click to draw a route from the start control. Click inside the end control or double-click to finish. Drag controls or route points to adjust.'

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Leg</h2>
        {start && (
          <div className="flex items-center gap-1">
            <LegExportDialog />
            {/* A course leg keeps its controls; only its routes are cleared. */}
            {(free || routes.length > 0) && (
              <Button size="xs" variant="ghost" onClick={clearLeg}>
                Clear
              </Button>
            )}
          </div>
        )}
      </div>

      {legs.length > 0 && (
        <Select
          value={legValue(selectedLeg)}
          onValueChange={(v) => {
            const leg = legs.find((l) => legValue({ kind: 'course', ...l }) === v)
            selectLeg(leg ? { kind: 'course', startId: leg.startId, endId: leg.endId } : { kind: 'free' })
          }}
        >
          <SelectTrigger size="sm" className="w-full" aria-label="Leg">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {legs.map((l) => (
              <SelectItem key={legValue({ kind: 'course', ...l })} value={legValue({ kind: 'course', ...l })}>
                Leg {l.label}
              </SelectItem>
            ))}
            <SelectItem value={FREE}>Free leg</SelectItem>
          </SelectContent>
        </Select>
      )}

      <p className="text-xs text-muted-foreground">{hint}</p>

      {comparison && (
        <p className="text-xs">
          <span className="text-muted-foreground">Straight line</span>{' '}
          <span className="font-medium tabular-nums">{formatDistance(comparison.straight)}</span>
        </p>
      )}

      {comparison && comparison.routes.length > 0 && (
        <ul className="flex flex-col gap-1">
          {comparison.routes.map((stats) => {
            const route = routes.find((r) => r.id === stats.id)!
            const shortest = stats.id === comparison.shortestId
            return (
              <li
                key={route.id}
                className="flex items-start gap-2 rounded-md p-1.5 data-[hovered=true]:bg-muted"
                data-hovered={hoveredRouteId === route.id}
                onMouseEnter={() => setHoveredRoute(route.id)}
                onMouseLeave={() => setHoveredRoute(null)}
              >
                <span className="mt-1 size-3 shrink-0 rounded-full" style={{ backgroundColor: route.color }} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <input
                      className="min-w-0 flex-1 truncate bg-transparent text-sm font-medium outline-none focus-visible:underline"
                      value={route.name}
                      aria-label="Route name"
                      // One undo step per rename, not per keystroke.
                      onFocus={checkpoint}
                      onChange={(e) => renameRoute(route.id, e.target.value, { record: false })}
                    />
                    <span className="text-sm font-semibold tabular-nums">{formatDistance(stats.length)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground tabular-nums">
                    {shortest ? (
                      routes.length > 1 && <Badge variant="secondary">Shortest</Badge>
                    ) : (
                      <span className="text-foreground">
                        +{Math.round(stats.diff)} m (+{pct(stats.diffRatio)})
                      </span>
                    )}
                    <span>+{pct(stats.overStraight)} vs straight</span>
                  </div>
                </div>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Remove ${route.name}`}
                  onClick={() => removeRoute(route.id)}
                >
                  <XIcon />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
