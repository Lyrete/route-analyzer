import { useEffect, useMemo, useRef, useState } from 'react'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { COURSES } from './courses'
import { GamePanel } from './GamePanel'
import { LegMap, type LegMapHandle, type LegMapRoute } from './LegMap'
import { playableLegs } from './legs'
import { compareLeg } from './score'
import { courseRoutes, type GameMode, routeAppearance, selectLeg, useGameStore } from './store'

/** The player's drawn route among the routes on the map. */
const DRAWN_ID = 'drawn'
const DRAWN_COLOR = '#0f172a'

/** Route choice training: pick the best of the given routes, or draw your own. */
export default function GameApp() {
  const course = useGameStore((s) => s.course)
  const quit = useGameStore((s) => s.quit)
  const loadAllRoutes = useGameStore((s) => s.loadAllRoutes)
  const mapRef = useRef<LegMapHandle>(null)

  useEffect(() => {
    void loadAllRoutes()
  }, [loadAllRoutes])

  return (
    <div className="flex h-svh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-3">
        <h1 className="font-heading text-sm font-semibold">Route Game</h1>
        {course && <span className="truncate text-sm text-muted-foreground">{course.name}</span>}
        <div className="ml-auto flex items-center gap-1">
          {course && (
            <Button variant="ghost" size="sm" onClick={quit}>
              Menu
            </Button>
          )}
          <ThemeToggle />
        </div>
      </header>
      {course ? (
        <>
          <main className="relative min-h-0 flex-1 bg-muted/40">
            <GameMap mapRef={mapRef} />
          </main>
          <footer className="shrink-0 border-t bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto max-w-xl">
              <GamePanel onUndo={() => mapRef.current?.undo()} onCancel={() => mapRef.current?.cancel()} />
            </div>
          </footer>
        </>
      ) : (
        <Menu />
      )}
    </div>
  )
}

/** The current leg with its routes: choices (choose mode, or once revealed) and the drawing. */
function GameMap({ mapRef }: { mapRef: React.Ref<LegMapHandle> }) {
  const course = useGameStore((s) => s.course)!
  const page = useGameStore((s) => s.map)
  const mapLoading = useGameStore((s) => s.mapLoading)
  const mapError = useGameStore((s) => s.mapError)
  const leg = useGameStore(selectLeg)
  const mode = useGameStore((s) => s.mode)
  const order = useGameStore((s) => s.order)
  const chosenId = useGameStore((s) => s.chosenId)
  const drawing = useGameStore((s) => s.drawing)
  const revealed = useGameStore((s) => s.revealed)
  const hoveredRouteId = useGameStore((s) => s.hoveredRouteId)
  const choose = useGameStore((s) => s.choose)
  const setHoveredRoute = useGameStore((s) => s.setHoveredRoute)
  const setDrawing = useGameStore((s) => s.setDrawing)
  const setDrawingInProgress = useGameStore((s) => s.setDrawingInProgress)
  const scale = course.map.scale

  const routes = useMemo(() => {
    if (!leg) return []
    const bestId = revealed ? compareLeg(leg, scale).shortestId : null
    const out: LegMapRoute[] =
      mode === 'choose' || revealed
        ? order.map((id) => {
            const { letter, color } = routeAppearance(order, id)
            return {
              id,
              color,
              waypoints: leg.routes.find((r) => r.id === id)!.waypoints,
              label: id === bestId ? `${letter} ★` : letter,
              showLength: revealed,
            }
          })
        : []
    if (drawing) out.push({ id: DRAWN_ID, color: DRAWN_COLOR, waypoints: drawing, label: revealed ? 'You' : null, showLength: true })
    return out
  }, [leg, mode, order, drawing, revealed, scale])

  const canChoose = mode === 'choose' && !revealed
  const drawingActive = mode === 'draw' && !revealed && !drawing

  return (
    <>
      <LegMap
        ref={mapRef}
        page={page}
        scale={scale}
        standard={course.map.standard}
        leg={leg}
        routes={routes}
        highlightId={hoveredRouteId ?? chosenId}
        onHover={canChoose ? setHoveredRoute : undefined}
        onRouteClick={canChoose ? (id) => id !== DRAWN_ID && choose(id) : null}
        // Measuring while drawing would give the answer away.
        drawing={drawingActive ? { onDrawn: setDrawing, onProgress: setDrawingInProgress, showLength: false } : null}
        frame={mode === 'choose' ? 'routes' : 'leg'}
      />
      {(mapLoading || mapError) && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
          {mapError ?? 'Loading map…'}
        </div>
      )}
    </>
  )
}

function Menu() {
  const start = useGameStore((s) => s.start)
  const routes = useGameStore((s) => s.routes)
  const [courseId, setCourseId] = useState(COURSES[0].id)
  const [mode, setMode] = useState<GameMode>('choose')
  const course = COURSES.find((c) => c.id === courseId)!
  const legCount = (c: (typeof COURSES)[number]) => playableLegs(c, courseRoutes({ routes }, c)).length

  return (
    <div className="flex flex-1 items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-5 rounded-xl border p-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading font-semibold">Practise route choice</h2>
          <p className="text-sm text-muted-foreground">
            Choose: pick the fastest of the given routes. Draw: draw the fastest route yourself.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="game-course">Course</Label>
          <Select value={courseId} onValueChange={setCourseId}>
            <SelectTrigger id="game-course" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COURSES.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                  {routes && ` (${legCount(c)} legs)`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label>Mode</Label>
          <ToggleGroup
            type="single"
            variant="outline"
            className="grid w-full grid-cols-2"
            value={mode}
            onValueChange={(v) => v && setMode(v as GameMode)}
          >
            <ToggleGroupItem value="choose" className="h-12">
              Choose
            </ToggleGroupItem>
            <ToggleGroupItem value="draw" className="h-12">
              Draw
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <Button size="lg" className="h-12" disabled={!routes || legCount(course) === 0} onClick={() => start(course, mode)}>
          Start
        </Button>
      </div>
    </div>
  )
}
