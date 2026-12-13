import { CheckIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatDistance } from '@/geo/scale'
import { compareLeg, type DrawResult } from './score'
import { type GameMode, type LegResult, routeAppearance, selectLeg, useGameStore } from './store'

const pct = (ratio: number) => `${ratio > 0 ? '+' : ''}${Math.round(ratio * 100)} %`

/** Big, thumb-sized buttons. */
const BIG = 'h-14 text-base'

const DRAW_VERDICT: Record<DrawResult['rating'], string> = {
  optimal: 'Optimal route!',
  good: 'Good route',
  long: 'There was a faster way',
  shorter: 'Shorter than the best known route: did it cross something impassable?',
}

interface GamePanelProps {
  /** Draw mode: remove the last point / drop the route being drawn (touch has no keyboard). */
  onUndo: () => void
  onCancel: () => void
}

/** Bottom bar: leg progress, the answer buttons, and the result once checked. */
export function GamePanel({ onUndo, onCancel }: GamePanelProps) {
  const mode = useGameStore((s) => s.mode)
  const legs = useGameStore((s) => s.legs)
  const legIndex = useGameStore((s) => s.legIndex)
  const leg = useGameStore(selectLeg)
  const results = useGameStore((s) => s.results)

  if (!leg) return <Summary />

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>
          <span className="font-heading font-semibold">Leg {leg.label}</span>
          <span className="text-muted-foreground">
            {' '}
            · {legIndex + 1}/{legs.length}
          </span>
        </span>
        {results.length > 0 && <span className="text-xs text-muted-foreground">{scoreText(mode, results)}</span>}
      </div>
      {mode === 'choose' ? <ChooseControls /> : <DrawControls onUndo={onUndo} onCancel={onCancel} />}
    </div>
  )
}

function ChooseControls() {
  const course = useGameStore((s) => s.course)!
  const leg = useGameStore(selectLeg)!
  const order = useGameStore((s) => s.order)
  const chosenId = useGameStore((s) => s.chosenId)
  const revealed = useGameStore((s) => s.revealed)
  const choose = useGameStore((s) => s.choose)
  const setHoveredRoute = useGameStore((s) => s.setHoveredRoute)
  const submit = useGameStore((s) => s.submit)
  const next = useGameStore((s) => s.next)
  const result = useGameStore((s) => (s.revealed ? s.results[s.results.length - 1] : null))
  const comparison = compareLeg(leg, course.map.scale)

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {order.map((id) => {
          const { letter, color } = routeAppearance(order, id)
          const stats = comparison.routes.find((r) => r.id === id)!
          const best = comparison.shortestId === id
          const chosen = chosenId === id
          return (
            <Button
              key={id}
              variant="outline"
              className={cn(BIG, 'h-auto min-h-14 flex-col gap-0.5 py-2', chosen && 'border-2')}
              style={chosen ? { borderColor: color } : undefined}
              aria-pressed={chosen}
              onClick={() => choose(id)}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setHoveredRoute(id)}
              onPointerLeave={() => setHoveredRoute(null)}
            >
              <span className="flex items-center gap-2 font-semibold">
                <span className="size-3.5 rounded-full" style={{ background: color }} />
                Route {letter}
                {revealed && best && ' ★'}
              </span>
              {revealed && (
                <span className="text-xs font-normal text-muted-foreground tabular-nums">
                  {formatDistance(stats.length)}
                  {!best && ` · ${pct(stats.diffRatio)}`}
                </span>
              )}
            </Button>
          )
        })}
      </div>
      {result && (
        <p className="flex items-center gap-1.5 text-sm font-medium">
          {result.correct ? <CheckIcon className="size-4 text-green-600" /> : <XIcon className="size-4 text-red-600" />}
          {result.correct ? 'Correct!' : `Route ${routeAppearance(order, comparison.shortestId!).letter} was faster.`}
        </p>
      )}
      {revealed ? (
        <Button className={BIG} onClick={next}>
          Next leg
        </Button>
      ) : (
        <Button className={BIG} disabled={!chosenId} onClick={submit}>
          {chosenId ? 'Check' : 'Pick a route'}
        </Button>
      )}
    </>
  )
}

function DrawControls({ onUndo, onCancel }: GamePanelProps) {
  const drawing = useGameStore((s) => s.drawing)
  const inProgress = useGameStore((s) => s.drawingInProgress)
  const revealed = useGameStore((s) => s.revealed)
  const setDrawing = useGameStore((s) => s.setDrawing)
  const submit = useGameStore((s) => s.submit)
  const next = useGameStore((s) => s.next)
  const result = useGameStore((s) => (s.revealed ? s.results[s.results.length - 1]?.draw : null))

  if (revealed) {
    return (
      <>
        {result && (
          <div className="flex flex-col gap-0.5 text-sm">
            <p className="font-medium">{DRAW_VERDICT[result.rating]}</p>
            <p className="text-muted-foreground tabular-nums">
              Yours {formatDistance(result.length)} · best {formatDistance(result.best)} ({pct(result.ratio)})
            </p>
          </div>
        )}
        <Button className={BIG} onClick={next}>
          Next leg
        </Button>
      </>
    )
  }

  return (
    <>
      <p className="text-sm text-muted-foreground">
        {drawing
          ? 'Happy with your route?'
          : inProgress
            ? 'Tap points along your route and finish inside the end circle.'
            : 'Draw the fastest route: tap inside the start circle to begin.'}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {drawing ? (
          <>
            <Button variant="outline" className={BIG} onClick={() => setDrawing(null)}>
              Draw again
            </Button>
            <Button className={BIG} onClick={submit}>
              Check
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" className={BIG} disabled={!inProgress} onClick={onUndo}>
              Undo point
            </Button>
            <Button variant="outline" className={BIG} disabled={!inProgress} onClick={onCancel}>
              Start over
            </Button>
          </>
        )}
      </div>
    </>
  )
}

function scoreText(mode: GameMode, results: LegResult[]): string {
  if (mode === 'choose') return `${results.filter((r) => r.correct).length}/${results.length} correct`
  const ratios = results.map((r) => Math.max(0, r.draw?.ratio ?? 0))
  const average = ratios.reduce((a, b) => a + b, 0) / Math.max(1, ratios.length)
  return `avg ${pct(average)} over best`
}

function Summary() {
  const course = useGameStore((s) => s.course)!
  const mode = useGameStore((s) => s.mode)
  const results = useGameStore((s) => s.results)
  const start = useGameStore((s) => s.start)
  const quit = useGameStore((s) => s.quit)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        <span className="font-heading font-semibold">Done!</span>{' '}
        {results.length ? scoreText(mode, results) : 'This course has no legs to play yet.'}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className={BIG} onClick={quit}>
          Menu
        </Button>
        <Button className={BIG} onClick={() => start(course, mode)}>
          Play again
        </Button>
      </div>
    </div>
  )
}
