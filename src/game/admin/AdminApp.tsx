import { ChevronLeftIcon, ChevronRightIcon, Trash2Icon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { compareRoutes, type Coord } from '@/geo/leg'
import { formatDistance } from '@/geo/scale'
import { ROUTE_COLORS } from '@/geo/symbols'
import { COURSES } from '../courses'
import { LegMap, type LegMapRoute } from '../LegMap'
import { courseLegs, type RoutesFile } from '../legs'
import { type GameMapPage, loadMapPage } from '../mapPage'
import { loadRoutes, routesFileName } from '../routes'

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

/** Saves a map's routes file through the dev server (see `gameAdmin` in vite.config.ts). */
async function saveRoutes(mapFile: string, data: RoutesFile) {
  const res = await fetch(`/__game-admin/routes/${routesFileName(mapFile)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!res.ok) throw new Error(await res.text())
}

/** Page millimetres to 0.01 mm, plenty for drawn routes. */
const round = (waypoints: Coord[]) => waypoints.map((p) => p.map((v) => Math.round(v * 100) / 100))

const letter = (i: number) => String.fromCharCode(65 + i)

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
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [hovered, setHovered] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    loadMapPage(course.map).then(
      (p) => !cancelled && setLoaded({ key: mapKey, page: p }),
      (err: unknown) => !cancelled && setLoaded({ key: mapKey, error: err instanceof Error ? err.message : String(err) }),
    )
    return () => {
      cancelled = true
    }
  }, [course.map, mapKey])

  useEffect(() => {
    if (files[mapFile]) return
    void loadRoutes(mapFile).then((data) => setFiles((f) => ({ ...f, [mapFile]: data })))
  }, [mapFile, files])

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
    setStatus('saving')
    saveRoutes(mapFile, next).then(
      () => setStatus('saved'),
      (err: unknown) => {
        console.error('Saving routes failed', err)
        setStatus('error')
      },
    )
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
        <span className="text-xs text-muted-foreground">
          {status === 'saving' && 'Saving…'}
          {status === 'saved' && `Saved to public/game-maps/${routesFileName(mapFile)}`}
          {status === 'error' && <span className="text-destructive">Saving failed (see console)</span>}
        </span>
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <main className="relative flex-1 bg-muted/40">
          <LegMap
            page={page}
            scale={course.map.scale}
            standard={course.map.standard}
            leg={leg}
            routes={mapRoutes}
            highlightId={hovered}
            drawing={file ? { onDrawn: (w) => updateLeg((routes) => [...routes, round(w)]), showLength: true } : null}
            frame="leg"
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
            Draw a route: click inside the start circle, click points along the way, finish inside the end circle.
            Backspace removes the last point, Esc cancels. A leg needs at least two routes to be played. [ and ] switch
            legs.
          </p>
        </aside>
      </div>
    </div>
  )
}
