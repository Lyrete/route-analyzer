import { XIcon } from 'lucide-react'
import { useMemo } from 'react'
import { LegExportDialog } from '@/components/LegExportDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { compareRoutes } from '@/geo/leg'
import { formatDistance } from '@/geo/scale'
import { selectLegEnd, selectLegStart, useMapStore } from '@/state/store'

const pct = (ratio: number) => `${Math.round(ratio * 100)} %`

export function LegPanel() {
  const tool = useMapStore((s) => s.tool)
  const start = useMapStore(selectLegStart)
  const end = useMapStore(selectLegEnd)
  const routes = useMapStore((s) => s.routes)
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
            <Button size="xs" variant="ghost" onClick={clearLeg}>
              Clear
            </Button>
          </div>
        )}
      </div>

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
