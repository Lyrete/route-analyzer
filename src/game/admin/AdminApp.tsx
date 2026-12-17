import { ChevronLeftIcon, ChevronRightIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { RoutingFixes, RoutingFixesFile } from '@/autoroute/fixes'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { DevReloadButton } from '@/dev/DevReloadButton'
import { compareRoutes, type Coord } from '@/geo/leg'
import { formatDistance } from '@/geo/scale'
import { ROUTE_COLORS } from '@/geo/symbols'
import { errorMessage } from '@/lib/utils'
import { COURSES } from '../courses'
import { LegMap, type LegMapOverlay, type LegMapRoute } from '../LegMap'
import { courseLegs, type RoutesFile } from '../legs'
import { type GameMapPage, loadMapPage } from '../mapPage'
import { loadRoutes, loadRoutingFixes, routesFileName, routingFileName } from '../routes'

type SaveStatus = { state: 'idle' | 'saving' | 'error' } | { state: 'saved'; file: string }
type Mode = 'routes' | 'fixes'
type FixTool = 'barrier' | 'link' | 'area'

/** Saves a file into public/game-maps through the dev server (see `gameAdmin` in vite.config.ts). */
async function saveFile(name: string, data: unknown) {
  const res = await fetch(`/__game-admin/routes/${name}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!res.ok) throw new Error(await res.text())
}

/** Page millimetres to 0.01 mm, plenty for drawn routes. */
const round = (waypoints: Coord[]) => waypoints.map((p) => p.map((v) => Math.round(v * 100) / 100))

const letter = (i: number) => String.fromCharCode(65 + i)

const noFixes = (): RoutingFixes => ({ barriers: [], links: [], areas: [] })

const FIX_HELP: Record<FixTool, string> = {
  barrier: 'Click points along a line that can’t be crossed (drawn as an out-of-bounds boundary); double-click to finish.',
  link: 'Draw from one end to the other (e.g. over a bridge, through a tunnel); double-click to finish.',
  area: 'Click the corners of an area whose terrain is wrong; click the first corner to close it.',
}

/** A page's fixes as a list, with ids for the map overlays. */
function fixList(fixes: RoutingFixes) {
  return [
    ...fixes.barriers.map((coords, i) => ({ id: `barrier-${i}`, kind: 'barrier' as const, i, coords, name: `Barrier ${i + 1}` })),
    ...fixes.links.map((l, i) => ({
      id: `link-${i}`,
      kind: 'link' as const,
      i,
      coords: l.path,
      oneWay: l.oneWay,
      name: `Link ${i + 1}${l.oneWay ? ' (one way)' : ''}${l.cost && l.cost !== 1 ? ` ×${l.cost}` : ''}`,
    })),
    ...fixes.areas.map((a, i) => ({ id: `area-${i}`, kind: a.terrain, i, coords: a.polygon, name: `Area ${i + 1} (${a.terrain})` })),
  ]
}

/**
 * Dev-only editor for the game's route choices: pick a leg, draw routes on it, delete them.
 * Every change is saved straight into the map's routes file.
 */
export default function AdminApp() {
  const [courseId, setCourseId] = useState(COURSES[0].id)
  const course = COURSES.find((c) => c.id === courseId)!
  const legs = useMemo(() => courseLegs(course), [course])
  const [legIndex, setLegIndex] = useState(0)
  const leg = legs[Math.min(legIndex, legs.length - 1)]
  const mapFile = course.map.file

  // The loaded map page, for the map it was loaded for.
  const mapKey = `${mapFile}#${course.map.page}`
  const [loaded, setLoaded] = useState<{ key: string; page?: GameMapPage; error?: string } | null>(null)
  const page = loaded?.key === mapKey ? (loaded.page ?? null) : null
  const mapError = loaded?.key === mapKey ? (loaded.error ?? null) : null
  // Routes files by map file.
  const [files, setFiles] = useState<Record<string, RoutesFile>>({})
  const [status, setStatus] = useState<SaveStatus>({ state: 'idle' })
  const [hovered, setHovered] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('routes')
  // Bumping the key rebuilds the map with the latest (hot-reloaded) code.
  const [reloadKey, setReloadKey] = useState(0)
  // Routing fixes files by map file, and the fix tool's settings.
  const [fixFiles, setFixFiles] = useState<Record<string, RoutingFixesFile>>({})
  const [fixTool, setFixTool] = useState<FixTool>('barrier')
  const [linkCost, setLinkCost] = useState('1')
  const [linkOneWay, setLinkOneWay] = useState(false)
  const [areaTerrain, setAreaTerrain] = useState<'passable' | 'impassable'>('impassable')

  useEffect(() => {
    let cancelled = false
    loadMapPage(course.map).then(
      (p) => !cancelled && setLoaded({ key: mapKey, page: p }),
      (err: unknown) => !cancelled && setLoaded({ key: mapKey, error: errorMessage(err) }),
    )
    return () => {
      cancelled = true
    }
  }, [course.map, mapKey])

  useEffect(() => {
    if (files[mapFile]) return
    void loadRoutes(mapFile).then((data) => setFiles((f) => ({ ...f, [mapFile]: data })))
  }, [mapFile, files])

  useEffect(() => {
    if (fixFiles[mapFile]) return
    void loadRoutingFixes(mapFile).then((data) => setFixFiles((f) => ({ ...f, [mapFile]: data })))
  }, [mapFile, fixFiles])

  const save = (name: string, data: unknown) => {
    setStatus({ state: 'saving' })
    saveFile(name, data).then(
      () => setStatus({ state: 'saved', file: name }),
      (err: unknown) => {
        console.error('Saving failed', err)
        setStatus({ state: 'error' })
      },
    )
  }

  const pageKey = String(course.map.page)
  const fixFile = fixFiles[mapFile]
  const fixes = fixFile?.[pageKey] ?? noFixes()
  const fixItems = fixList(fixes)
  const overlays: LegMapOverlay[] = fixItems
  const updateFixes = (change: (f: RoutingFixes) => RoutingFixes) => {
    if (!fixFile) return
    const next = { ...fixFile, [pageKey]: change(fixes) }
    setFixFiles((f) => ({ ...f, [mapFile]: next }))
    save(routingFileName(mapFile), next)
  }
  const addFix = (coords: Coord[]) => {
    const c = round(coords)
    if (fixTool === 'barrier' && c.length > 1) updateFixes((f) => ({ ...f, barriers: [...f.barriers, c] }))
    if (fixTool === 'link' && c.length > 1) {
      const cost = Number(linkCost)
      const link = {
        path: c,
        ...(Number.isFinite(cost) && cost > 0 && cost !== 1 ? { cost } : {}),
        ...(linkOneWay ? { oneWay: true } : {}),
      }
      updateFixes((f) => ({ ...f, links: [...f.links, link] }))
    }
    if (fixTool === 'area' && c.length > 3) updateFixes((f) => ({ ...f, areas: [...f.areas, { polygon: c, terrain: areaTerrain }] }))
  }
  const deleteFix = (kind: 'barrier' | 'link' | 'area', i: number) => {
    setHovered(null)
    updateFixes((f) => ({
      barriers: kind === 'barrier' ? f.barriers.filter((_, j) => j !== i) : f.barriers,
      links: kind === 'link' ? f.links.filter((_, j) => j !== i) : f.links,
      areas: kind === 'area' ? f.areas.filter((_, j) => j !== i) : f.areas,
    }))
  }

  const file = files[mapFile]
  const legRoutes = useMemo(() => file?.[course.id]?.[leg.label] ?? [], [file, course.id, leg.label])
  const routeCount = (label: string) => file?.[course.id]?.[label]?.length ?? 0

  const updateLeg = (change: (routes: Coord[][]) => Coord[][]) => {
    if (!file) return
    const courseRoutes = { ...file[course.id] }
    const routes = change(courseRoutes[leg.label] ?? [])
    if (routes.length) courseRoutes[leg.label] = routes
    else delete courseRoutes[leg.label]
    const next = { ...file, [course.id]: courseRoutes }
    setFiles((f) => ({ ...f, [mapFile]: next }))
    save(routesFileName(mapFile), next)
  }

  const go = (delta: number) => {
    setHovered(null)
    setLegIndex((i) => Math.max(0, Math.min(legs.length - 1, i + delta)))
  }

  // [ and ] step through the legs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [role="combobox"]')) return
      if (e.key === '[') go(-1)
      else if (e.key === ']') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const comparison = compareRoutes(
    legRoutes.map((waypoints, i) => ({ id: String(i), waypoints })),
    leg.start,
    leg.end,
    course.map.scale,
  )
  const mapRoutes: LegMapRoute[] = legRoutes.map((waypoints, i) => ({
    id: String(i),
    color: ROUTE_COLORS[i % ROUTE_COLORS.length],
    waypoints,
    label: letter(i),
    showLength: true,
  }))

  return (
    <div className="flex h-svh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4">
        <h1 className="font-heading text-sm font-semibold">Route Game admin</h1>
        <Select
          value={courseId}
          onValueChange={(v) => {
            setCourseId(v)
            setLegIndex(0)
          }}
        >
          <SelectTrigger size="sm" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {COURSES.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={mode}
          onValueChange={(v) => {
            if (!v) return
            setHovered(null)
            setMode(v as Mode)
          }}
        >
          <ToggleGroupItem value="routes">Routes</ToggleGroupItem>
          <ToggleGroupItem value="fixes">Fixes</ToggleGroupItem>
        </ToggleGroup>
        <span className="text-xs text-muted-foreground">
          {status.state === 'saving' && 'Saving…'}
          {status.state === 'saved' && `Saved to public/game-maps/${status.file}`}
          {status.state === 'error' && <span className="text-destructive">Saving failed (see console)</span>}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {page && <DevReloadButton onReload={() => setReloadKey((k) => k + 1)} />}
          <ThemeToggle />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <main className="relative flex-1 bg-muted/40">
          <LegMap
            key={reloadKey}
            page={page}
            scale={course.map.scale}
            standard={course.map.standard}
            leg={leg}
            routes={mapRoutes}
            highlightId={hovered}
            drawing={mode === 'routes' && file ? { onDrawn: (w) => updateLeg((routes) => [...routes, round(w)]), showLength: true } : null}
            overlays={overlays}
            overlaysFaded={mode === 'routes'}
            freeDraw={mode === 'fixes' && fixFile ? { type: fixTool === 'area' ? 'Polygon' : 'LineString', onDrawn: addFix } : null}
            frame="routes"
          />
          {mapError && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
              {mapError}
            </div>
          )}
        </main>
        <aside className="flex w-80 shrink-0 flex-col gap-4 overflow-y-auto border-l p-4">
          <div className="flex items-center gap-2">
            <Button size="icon-sm" variant="outline" aria-label="Previous leg ([)" disabled={legIndex === 0} onClick={() => go(-1)}>
              <ChevronLeftIcon />
            </Button>
            <Select
              value={String(legIndex)}
              onValueChange={(v) => {
                setHovered(null)
                setLegIndex(Number(v))
              }}
            >
              <SelectTrigger size="sm" className="flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {legs.map((l, i) => (
                  <SelectItem key={l.label} value={String(i)}>
                    Leg {l.label} ({routeCount(l.label)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Next leg (])"
              disabled={legIndex === legs.length - 1}
              onClick={() => go(1)}
            >
              <ChevronRightIcon />
            </Button>
          </div>
          {mode === 'fixes' && (
            <FixesPanel
              tool={fixTool}
              onTool={setFixTool}
              linkCost={linkCost}
              onLinkCost={setLinkCost}
              linkOneWay={linkOneWay}
              onLinkOneWay={setLinkOneWay}
              areaTerrain={areaTerrain}
              onAreaTerrain={setAreaTerrain}
              items={fixItems}
              onHover={setHovered}
              onDelete={(item) => deleteFix(item.kind === 'passable' || item.kind === 'impassable' ? 'area' : item.kind, item.i)}
              fileName={routingFileName(mapFile)}
            />
          )}
          {mode === 'routes' && (
            <>
              <div className="flex flex-col gap-1">
                {legRoutes.length === 0 && <p className="text-sm text-muted-foreground">No routes yet.</p>}
                {comparison.routes.map((r, i) => (
                  <div
                    key={r.id}
                    className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted"
                    onPointerEnter={() => setHovered(r.id)}
                    onPointerLeave={() => setHovered(null)}
                  >
                    <span className="size-3 rounded-full" style={{ background: ROUTE_COLORS[i % ROUTE_COLORS.length] }} />
                    <span className="font-medium">Route {letter(i)}</span>
                    <span className="ml-auto text-muted-foreground tabular-nums">
                      {formatDistance(r.length)}
                      {comparison.shortestId === r.id && legRoutes.length > 1 ? ' ★' : ''}
                    </span>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Delete route ${letter(i)}`}
                      onClick={() => {
                        setHovered(null)
                        updateLeg((routes) => routes.filter((_, j) => j !== i))
                      }}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Draw a route: click inside the start circle, click points along the way, finish inside the end circle. Backspace removes the
                last point, Esc cancels. A leg needs at least two routes to be played. [ and ] switch legs.
              </p>
            </>
          )}
        </aside>
      </div>
    </div>
  )
}

interface FixesPanelProps {
  tool: FixTool
  onTool: (tool: FixTool) => void
  linkCost: string
  onLinkCost: (cost: string) => void
  linkOneWay: boolean
  onLinkOneWay: (oneWay: boolean) => void
  areaTerrain: 'passable' | 'impassable'
  onAreaTerrain: (terrain: 'passable' | 'impassable') => void
  items: ReturnType<typeof fixList>
  onHover: (id: string | null) => void
  onDelete: (item: ReturnType<typeof fixList>[number]) => void
  fileName: string
}

/** Tools and list of the map page's routing fixes (used by `bun run autoroute`). */
function FixesPanel(props: FixesPanelProps) {
  const { tool, items } = props
  return (
    <>
      <ToggleGroup type="single" size="sm" variant="outline" value={tool} onValueChange={(v) => v && props.onTool(v as FixTool)}>
        <ToggleGroupItem value="barrier">Barrier</ToggleGroupItem>
        <ToggleGroupItem value="link">Link</ToggleGroupItem>
        <ToggleGroupItem value="area">Area</ToggleGroupItem>
      </ToggleGroup>
      {tool === 'link' && (
        <div className="flex items-center gap-3">
          <Label htmlFor="link-cost" className="text-sm">
            Cost ×
          </Label>
          <Input
            id="link-cost"
            type="number"
            min="0.1"
            step="0.1"
            className="h-8 w-20"
            value={props.linkCost}
            onChange={(e) => props.onLinkCost(e.target.value)}
          />
          <Label className="ml-auto text-sm">
            <input type="checkbox" checked={props.linkOneWay} onChange={(e) => props.onLinkOneWay(e.target.checked)} />
            One way
          </Label>
        </div>
      )}
      {tool === 'area' && (
        <Select value={props.areaTerrain} onValueChange={(v) => props.onAreaTerrain(v as 'passable' | 'impassable')}>
          <SelectTrigger size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="impassable">Impassable</SelectItem>
            <SelectItem value="passable">Passable</SelectItem>
          </SelectContent>
        </Select>
      )}
      <p className="text-xs text-muted-foreground">{FIX_HELP[tool]} Backspace removes the last point, Esc cancels.</p>
      <div className="flex flex-col gap-1">
        {items.length === 0 && <p className="text-sm text-muted-foreground">No fixes on this map page.</p>}
        {items.map((item) => (
          <div
            key={item.id}
            className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted"
            onPointerEnter={() => props.onHover(item.id)}
            onPointerLeave={() => props.onHover(null)}
          >
            <span className="font-medium">{item.name}</span>
            <Button
              size="icon-xs"
              variant="ghost"
              className="ml-auto"
              aria-label={`Delete ${item.name}`}
              onClick={() => props.onDelete(item)}
            >
              <Trash2Icon />
            </Button>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Fixes apply to the whole map page and are saved to public/game-maps/{props.fileName}. Run{' '}
        <code>bun run autoroute &lt;course&gt;</code> to see their effect.
      </p>
    </>
  )
}
