import { XIcon } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { LegExportDialog } from '@/components/LegExportDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { courseLegs } from '@/geo/course'
import { type ClimbEstimate, climbEstimate } from '@/geo/contours'
import { compareRoutes, routePath } from '@/geo/leg'
import { formatDistance } from '@/geo/scale'
import { type CrossingsResult, useContourCrossings } from '@/hooks/useContourCrossings'
import {
  type LegSelection,
  legRoutes,
  selectLegEnd,
  selectLegHeight,
  selectLegStart,
  useMapStore,
} from '@/state/store'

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
  const viewOnly = useMapStore((s) => s.viewOnly)

  const contourInterval = useMapStore((s) => s.contourInterval)
  const legHeight = useMapStore(selectLegHeight)
  const paths = useMemo(
    () => (start && end ? routes.map((r) => ({ id: r.id, path: routePath(start, r.waypoints, end) })) : []),
    [routes, start, end],
  )
  const crossings = useContourCrossings(paths)

  const comparison = useMemo(
    () => (start && end ? compareRoutes(routes, start, end, originalScale) : null),
    [routes, start, end, originalScale],
  )

  let hint: string
  if (viewOnly) hint = 'Shared course: routes of the selected leg.'
  else if (tool !== 'leg') hint = 'Choose Leg in the toolbar to compare route choices between two controls.'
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
            {!viewOnly && (free || routes.length > 0) && (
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
            {!viewOnly && <SelectItem value={FREE}>Free leg</SelectItem>}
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

      {comparison && comparison.routes.length > 0 && (viewOnly ? <HeightInfo /> : <HeightFields />)}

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
                    {viewOnly ? (
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{route.name}</span>
                    ) : (
                      <input
                        className="min-w-0 flex-1 truncate bg-transparent text-sm font-medium outline-none focus-visible:underline"
                        value={route.name}
                        aria-label="Route name"
                        // One undo step per rename, not per keystroke.
                        onFocus={checkpoint}
                        onChange={(e) => renameRoute(route.id, e.target.value, { record: false })}
                      />
                    )}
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
                  <ClimbLine result={crossings[route.id]} interval={contourInterval} dh={legHeight} />
                </div>
                {!viewOnly && (
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Remove ${route.name}`}
                    onClick={() => removeRoute(route.id)}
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

function ClimbLine({ result, interval, dh }: { result: CrossingsResult; interval: number; dh: number | null }) {
  if (result === 'failed') return <span className="text-xs text-muted-foreground">Contours: not available</span>
  if (!result || result === 'pending') return <span className="text-xs text-muted-foreground">Contours…</span>
  const count = result.points.length
  const est: ClimbEstimate = climbEstimate(count, interval, dh)
  const m = (v: number) => `${Number(v.toFixed(1))} m`
  return (
    <span
      className="text-xs text-muted-foreground tabular-nums"
      title="Approximate: counts brown lines the route crosses. Knolls, brown text and earth banks are ignored where recognised; form lines count as full contours."
    >
      ≈ {count} {count === 1 ? 'contour' : 'contours'} ({m(est.total)} up + down)
      {result.ignored.length > 0 && `, ${result.ignored.length} ignored`}
      {est.climb !== undefined && est.descent !== undefined && (
        <span className={est.inconsistent ? 'text-destructive' : 'text-foreground'}>
          {' '}
          ↑ {m(est.climb)} ↓ {m(est.descent)}
        </span>
      )}
    </span>
  )
}

/** The selected leg's height difference and the map's contour interval, read-only. */
function HeightInfo() {
  const legHeight = useMapStore(selectLegHeight)
  const contourInterval = useMapStore((s) => s.contourInterval)
  return (
    <p className="flex flex-wrap gap-x-3 text-xs tabular-nums">
      {legHeight != null && (
        <span>
          <span className="text-muted-foreground">Height diff.</span> {legHeight} m
        </span>
      )}
      <span>
        <span className="text-muted-foreground">Contour interval</span> {contourInterval} m
      </span>
    </p>
  )
}

/** Parses a typed number ("2,5" too); null when empty or invalid. */
function parseNumber(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'))
  return text.trim() === '' || !Number.isFinite(n) ? null : n
}

/** The selected leg's height difference and the map's contour interval. */
function HeightFields() {
  const id = useId()
  const legHeight = useMapStore(selectLegHeight)
  const setLegHeight = useMapStore((s) => s.setLegHeight)
  const contourInterval = useMapStore((s) => s.contourInterval)
  const setContourInterval = useMapStore((s) => s.setContourInterval)
  const checkpoint = useMapStore((s) => s.checkpoint)

  // Local text, so partial input like "-" or "2," can be typed.
  const [dhText, setDhText] = useState(legHeight == null ? '' : String(legHeight))
  const [intervalText, setIntervalText] = useState(String(contourInterval))
  // Follow store changes (another leg, undo, a new map), but not our own while typing.
  const [seen, setSeen] = useState({ legHeight, contourInterval })
  if (seen.legHeight !== legHeight || seen.contourInterval !== contourInterval) {
    setSeen({ legHeight, contourInterval })
    if (parseNumber(dhText) !== legHeight) setDhText(legHeight == null ? '' : String(legHeight))
    if (parseNumber(intervalText) !== contourInterval) setIntervalText(String(contourInterval))
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <label htmlFor={`${id}-dh`} className="flex items-center gap-1.5">
        <span className="text-muted-foreground" title="Finish minus start, e.g. -5 for a leg that goes down 5 m">
          Height diff.
        </span>
        <Input
          id={`${id}-dh`}
          className="h-7 w-16 px-2 text-xs md:text-xs"
          inputMode="decimal"
          placeholder="?"
          value={dhText}
          // One undo step per edit, not per keystroke.
          onFocus={checkpoint}
          onChange={(e) => {
            setDhText(e.target.value)
            const n = parseNumber(e.target.value)
            if (n !== null || e.target.value.trim() === '') setLegHeight(n, { record: false })
          }}
        />
        m
      </label>
      <label htmlFor={`${id}-interval`} className="flex items-center gap-1.5">
        <span className="text-muted-foreground">Contour interval</span>
        <Input
          id={`${id}-interval`}
          className="h-7 w-14 px-2 text-xs md:text-xs"
          inputMode="decimal"
          value={intervalText}
          onChange={(e) => {
            setIntervalText(e.target.value)
            const n = parseNumber(e.target.value)
            if (n !== null && n > 0) setContourInterval(n)
          }}
          onBlur={() => setIntervalText(String(contourInterval))}
        />
        m
      </label>
    </div>
  )
}
