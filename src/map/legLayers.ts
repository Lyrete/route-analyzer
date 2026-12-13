import Feature, { type FeatureLike } from 'ol/Feature.js'
import LineString from 'ol/geom/LineString.js'
import MultiPoint from 'ol/geom/MultiPoint.js'
import Point from 'ol/geom/Point.js'
import type SimpleGeometry from 'ol/geom/SimpleGeometry.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Circle, Fill, RegularShape, Stroke, Style, Text } from 'ol/style.js'
import { type ControlKind, numberPosition, startRotation } from '@/geo/course'
import { placeLabels } from '@/geo/labels'
import { routePath, rotatePoint, trimLine } from '@/geo/leg'
import { formatDistance, lineLength, mmToGround } from '@/geo/scale'
import { type MapStandard } from '@/geo/standards'
import { OVERPRINT_COLOR, overprintOnPage, type OverprintSizes } from '@/geo/symbols'
import type { Control, Route } from '@/state/store'

/** Course control kinds, plus the free leg's plain circles. */
export type SymbolKind = ControlKind | 'free'

/**
 * Re-render on every frame while zooming / panning. Overprint symbols are sized in paper mm,
 * so otherwise they'd only resize when the zoom ends. Cheap: only a handful of features.
 */
export const SMOOTH = { updateWhileAnimating: true, updateWhileInteracting: true } as const

export interface LegStyleContext {
  standard: () => MapStandard
  originalScale: () => number
  targetScale: () => number
  hoveredRouteId: () => string | null
  /** Control under the pointer (highlighted to show it can be dragged). */
  hoveredControlId: () => string | null
  /** View rotation (labels are placed in screen space). */
  rotation: () => number
  /** Leg to show at full strength with the rest of the course faded; null = no fading. */
  highlightLeg: () => { startId: string; endId: string } | null
  /** Detected contour crossings of a route path (page mm), once known. */
  crossings: (path: number[][]) => { points: number[][]; ignored: number[][] } | null
  /** Label of a route given its formatted length; null hides it. Default: the length. */
  routeLabel?: (routeId: string, length: string) => string | null
  /** Show a hovered route's points (they can be dragged). Default: true. */
  routeHandles?: boolean
}

/** Brown crossing that was not counted (knoll, text, earth bank). */
const IGNORED_CROSSING_STYLE = new Style({
  image: new Circle({ radius: 3, fill: new Fill({ color: 'white' }), stroke: new Stroke({ color: '#a1a1aa', width: 1.5 }) }),
  zIndex: 3,
})

/** Tick marking a detected contour crossing on the hovered route. */
const CROSSING_STYLE = new Style({
  image: new Circle({ radius: 3.5, fill: new Fill({ color: 'white' }), stroke: new Stroke({ color: '#b45309', width: 2 }) }),
  zIndex: 3,
})

/** Opacity of the course outside the highlighted leg. */
const FADED = 0.35

const LABEL_FONT = '600 11px "Geist Variable", sans-serif'
/** Label box incl. padding [2, 4, 1, 4] (px). */
const LABEL_HEIGHT = 16
let measureContext: CanvasRenderingContext2D | null = null
function labelWidth(text: string): number {
  measureContext ??= document.createElement('canvas').getContext('2d')!
  measureContext.font = LABEL_FONT
  return measureContext.measureText(text).width + 8
}

/** Point handle of a route: `grab` = an existing point under the pointer, `add` = where a new one would go. */
export function routePointStyle(color: string, kind: 'point' | 'grab' | 'add'): Style {
  const image =
    kind === 'grab'
      ? new Circle({ radius: 6.5, fill: new Fill({ color }), stroke: new Stroke({ color: 'white', width: 2 }) })
      : new Circle({
          radius: kind === 'add' ? 4.5 : 4,
          fill: new Fill({ color: 'white' }),
          stroke: new Stroke({ color, width: 2 }),
        })
  return new Style({ image, zIndex: 2 })
}

export type { OverprintSizes }

/** Overprint symbol sizes in page mm at the current standard and scales. */
export function overprintSizes(ctx: Pick<LegStyleContext, 'standard' | 'originalScale'>) {
  return overprintOnPage(ctx.standard(), ctx.originalScale())
}

/** How far a symbol reaches from its centre (lines stop there, clicks inside it hit it). */
export function symbolRadius(kind: SymbolKind, sizes: OverprintSizes): number {
  if (kind === 'start') return sizes.startRadius
  if (kind === 'finish') return sizes.finishOuter
  return sizes.radius
}

/**
 * Course symbol at a `resolution`: start triangle (pointing `rotation` radians clockwise
 * from map up), control circle or finish double circle.
 */
export function symbolStyle(
  kind: SymbolKind,
  sizes: OverprintSizes,
  resolution: number,
  opts: { opacity?: number; hovered?: boolean; rotation?: number } = {},
): Style[] {
  const { opacity = 1, hovered = false, rotation = 0 } = opts
  const lineWidthPx = sizes.lineWidth / resolution
  if (kind === 'control' || kind === 'free') {
    return [controlStyle(sizes.radius / resolution, lineWidthPx, opacity, hovered)]
  }
  const width = Math.max(1, lineWidthPx) + (hovered ? 1.5 : 0)
  const stroke = new Stroke({ color: withAlpha(OVERPRINT_COLOR, opacity), width })
  const fill = new Fill({ color: hovered ? withAlpha(OVERPRINT_COLOR, 0.15) : 'rgba(255,255,255,0.01)' })
  if (kind === 'start') {
    return [
      new Style({
        image: new RegularShape({
          points: 3,
          radius: sizes.startRadius / resolution,
          rotation,
          rotateWithView: true,
          fill,
          stroke,
        }),
      }),
    ]
  }
  return [
    new Style({ image: new Circle({ radius: sizes.finishOuter / resolution, fill, stroke }) }),
    new Style({ image: new Circle({ radius: sizes.finishInner / resolution, stroke }) }),
  ]
}

const NUMBER_FONT_FAMILY = '"Geist Variable", sans-serif'

/** Control number beside its circle. */
function numberStyle(text: string, at: number[], sizes: OverprintSizes, resolution: number, opacity: number): Style {
  // The number height is the height of the digits; the font size is a bit more.
  const px = Math.max(8, (sizes.numberHeight / resolution) * 1.35)
  return new Style({
    geometry: new Point(at),
    text: new Text({
      text,
      font: `500 ${px}px ${NUMBER_FONT_FAMILY}`,
      fill: new Fill({ color: withAlpha(OVERPRINT_COLOR, opacity) }),
      stroke: new Stroke({ color: `rgba(255,255,255,${0.85 * opacity})`, width: 3 }),
    }),
  })
}

/**
 * Purple control circle. The faint fill makes the whole circle grabbable; a hovered
 * control gets a tinted fill and a heavier ring to show it can be moved.
 */
export function controlStyle(radiusPx: number, lineWidthPx: number, opacity = 1, hovered = false): Style {
  const width = Math.max(1, lineWidthPx)
  return new Style({
    image: new Circle({
      radius: radiusPx,
      fill: new Fill({ color: hovered ? withAlpha(OVERPRINT_COLOR, 0.15) : 'rgba(255,255,255,0.01)' }),
      stroke: new Stroke({ color: withAlpha(OVERPRINT_COLOR, opacity), width: hovered ? width + 1.5 : width }),
    }),
  })
}

export function withAlpha(hex: string, alpha: number): string {
  if (alpha >= 1) return hex
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

export function routeLabel(text: string, at: number[], color: string): Style {
  return new Style({
    geometry: new Point(at),
    text: new Text({
      text,
      font: LABEL_FONT,
      fill: new Fill({ color: 'white' }),
      backgroundFill: new Fill({ color }),
      padding: [2, 4, 1, 4],
    }),
  })
}

/**
 * Layers for the leg being analysed: the straight leg line, the route choices and the
 * start/end control circles (top). Route features carry the full path
 * (start → waypoints → end) so they can be edited with ol/interaction/Modify.
 */
export function createLegLayers(ctx: LegStyleContext) {
  const controlSource = new VectorSource<Feature<SimpleGeometry>>()
  const routeSource = new VectorSource<Feature<SimpleGeometry>>()
  const legLineSource = new VectorSource<Feature<SimpleGeometry>>()

  const legLineLayer = new VectorLayer({
    source: legLineSource,
    ...SMOOTH,
    style: (feature: FeatureLike, resolution: number) => {
      const sizes = overprintSizes(ctx)
      const coords = (feature.getGeometry() as LineString).getCoordinates()
      const trimmed = trimLine(
        coords,
        symbolRadius(feature.get('fromKind') as SymbolKind, sizes),
        symbolRadius(feature.get('toKind') as SymbolKind, sizes),
      )
      if (trimmed.length < 2) return undefined
      const opacity = faded(ctx, feature.get('fromId') as string, feature.get('toId') as string) ? FADED : 1
      return new Style({
        geometry: new LineString(trimmed),
        stroke: new Stroke({
          color: withAlpha(OVERPRINT_COLOR, opacity),
          width: Math.max(1, sizes.lineWidth / resolution),
        }),
      })
    },
  })

  const labelText = (id: string, coords: number[][]) => {
    const length = formatDistance(mmToGround(lineLength(coords), ctx.originalScale()))
    return ctx.routeLabel ? ctx.routeLabel(id, length) : length
  }

  // Length labels sit beside their route, clear of every line, control and other label.
  // Placed together in screen pixels; recomputed when the view or the content changes.
  let labelCache: { key: string; positions: Map<string, number[]> } | null = null
  let labelRevision = 0
  const labelPositions = (resolution: number) => {
    const rotation = ctx.rotation()
    const key = [
      resolution,
      rotation,
      routeSource.getRevision(),
      legLineSource.getRevision(),
      controlSource.getRevision(),
      ctx.originalScale(),
      ctx.targetScale(),
      labelRevision,
    ].join('|')
    if (labelCache?.key === key) return labelCache.positions
    const toScreen = (p: number[]) => rotatePoint(p, -rotation).map((v) => v / resolution)
    const toMap = (s: number[]) => rotatePoint([s[0] * resolution, s[1] * resolution], rotation)
    // In list order, so labels don't swap places as routes change.
    const features = routeSource.getFeatures().sort((a, b) => (a.get('order') as number) - (b.get('order') as number))
    const routes = features.flatMap((f) => {
      const coords = (f.getGeometry() as LineString).getCoordinates()
      const id = String(f.getId())
      const text = labelText(id, coords)
      return text ? [{ id, coords, text, screen: coords.map(toScreen) }] : []
    })
    const sizes = overprintSizes(ctx)
    const placed = placeLabels(
      // Hidden when zoomed out so far that labels would cover the leg.
      routes
        .filter((r) => lineLength(r.coords) / resolution > 60)
        .map((r) => ({
          id: r.id,
          path: r.screen,
          width: labelWidth(r.text),
          height: LABEL_HEIGHT,
        })),
      {
        lines: legLineSource.getFeatures().map((f) => (f.getGeometry() as LineString).getCoordinates().map(toScreen)),
        circles: controlSource.getFeatures().map((f) => ({
          center: toScreen((f.getGeometry() as Point).getCoordinates()),
          radius: symbolRadius(f.get('kind') as SymbolKind, sizes) / resolution + 2,
        })),
      },
      // Clear of the white route halo.
      { gap: 6, padding: 2 },
    )
    const positions = new Map([...placed].map(([id, s]) => [id, toMap(s)]))
    labelCache = { key, positions }
    return positions
  }

  // Routes run all the way to the control centres (where they are measured from).
  const routeLayer = new VectorLayer({
    source: routeSource,
    ...SMOOTH,
    style: (feature: FeatureLike, resolution: number) => {
      const coords = (feature.getGeometry() as LineString).getCoordinates()
      const color = feature.get('color') as string
      const hovered = ctx.hoveredRouteId() === feature.getId()
      const width = hovered ? 4 : 2.5
      const styles = [
        new Style({ stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: width + 3 }) }),
        new Style({ stroke: new Stroke({ color, width }), zIndex: hovered ? 1 : 0 }),
      ]
      // Hovered: show the route's own points, so it is clear what can be dragged.
      if (hovered && ctx.routeHandles !== false && coords.length > 2) {
        const handle = routePointStyle(color, 'point')
        handle.setGeometry(new MultiPoint(coords.slice(1, -1)))
        styles.push(handle)
      }
      // Hovered: show where contours were counted, so the estimate can be checked.
      const crossings = hovered ? ctx.crossings(coords) : null
      for (const [points, style] of [
        [crossings?.points, CROSSING_STYLE],
        [crossings?.ignored, IGNORED_CROSSING_STYLE],
      ] as const) {
        if (!points?.length) continue
        const ticks = style.clone()
        ticks.setGeometry(new MultiPoint(points))
        styles.push(ticks)
      }
      const id = String(feature.getId())
      const at = labelPositions(resolution).get(id)
      const text = at && labelText(id, coords)
      if (at && text) styles.push(routeLabel(text, at, color))
      return styles
    },
  })

  const controlLayer = new VectorLayer({
    source: controlSource,
    ...SMOOTH,
    style: (feature: FeatureLike, resolution: number) => {
      const sizes = overprintSizes(ctx)
      const id = String(feature.getId())
      const kind = feature.get('kind') as SymbolKind
      const opacity = kind !== 'free' && faded(ctx, id, id) ? FADED : 1
      const styles = symbolStyle(kind, sizes, resolution, {
        opacity,
        hovered: ctx.hoveredControlId() === id,
        rotation: feature.get('rotation') as number | undefined,
      })
      const label = feature.get('label') as string | undefined
      if (label) {
        const cur = (feature.getGeometry() as Point).getCoordinates()
        const offset = sizes.radius + sizes.numberHeight * 0.75
        const at = numberPosition(feature.get('prev') as number[] | null, cur, feature.get('next') as number[] | null, offset)
        styles.push(numberStyle(label, at, sizes, resolution, opacity))
      }
      return styles
    },
  })

  /**
   * Updates features in place (by id), so features being dragged or edited stay intact.
   * `freeControls` are the free leg's (shown only while it is selected); `start`, `end` and
   * `routes` belong to the selected leg.
   */
  const sync = (content: {
    course: CourseSymbol[]
    freeControls: Control[]
    start: number[] | null
    end: number[] | null
    routes: Route[]
  }) => {
    const { course, freeControls, start, end, routes } = content
    syncFeatures(
      controlSource,
      [
        ...course.map((c, i) => ({
          id: c.id,
          coords: c.coord,
          props: {
            kind: c.kind,
            label: c.kind === 'control' ? String(i) : undefined,
            rotation: c.kind === 'start' && course[1] ? startRotation(c.coord, course[1].coord) : 0,
            prev: course[i - 1]?.coord ?? null,
            next: course[i + 1]?.coord ?? null,
          },
        })),
        ...freeControls.map((c) => ({ id: c.id, coords: c.coord, props: { kind: 'free' } })),
      ],
      (coords) => new Point(coords),
    )
    const legLine = (a: { id: string; coord: number[] }, b: { id: string; coord: number[] }, fromKind: SymbolKind, toKind: SymbolKind) => ({
      id: `leg:${a.id}:${b.id}`,
      coords: [a.coord, b.coord],
      props: { fromId: a.id, toId: b.id, fromKind, toKind },
    })
    syncFeatures(
      legLineSource,
      [
        ...course.slice(1).map((c, i) => legLine(course[i], c, course[i].kind, c.kind)),
        ...(freeControls.length === 2 ? [legLine(freeControls[0], freeControls[1], 'free', 'free')] : []),
      ],
      (coords) => new LineString(coords),
    )
    syncFeatures(
      routeSource,
      start && end
        ? routes.map((r) => ({ id: r.id, coords: routePath(start, r.waypoints, end), props: { color: r.color } }))
        : [],
      (coords) => new LineString(coords),
    )
    routes.forEach((r, i) => routeSource.getFeatureById(r.id)?.set('order', i, true))
  }

  const refresh = () => {
    // Label texts may have changed (they come from the context).
    labelRevision++
    legLineLayer.changed()
    routeLayer.changed()
    controlLayer.changed()
  }

  return {
    layers: [legLineLayer, routeLayer, controlLayer],
    controlLayer,
    routeLayer,
    routeSource,
    sync,
    refresh,
  }
}

/** A course control with its symbol kind. */
export interface CourseSymbol extends Control {
  kind: ControlKind
}

/** Whether something between controls `a` and `b` lies outside the highlighted leg. */
function faded(ctx: LegStyleContext, a: string, b: string): boolean {
  const leg = ctx.highlightLeg()
  if (!leg) return false
  const ids = [leg.startId, leg.endId]
  return !(ids.includes(a) && ids.includes(b))
}

interface FeatureSpec<C> {
  id: string
  coords: C
  props?: Record<string, unknown>
}

function syncFeatures<C extends number[] | number[][]>(
  source: VectorSource<Feature<SimpleGeometry>>,
  specs: FeatureSpec<C>[],
  create: (coords: C) => SimpleGeometry,
) {
  const wanted = new Set(specs.map((s) => s.id))
  for (const f of source.getFeatures()) {
    if (!wanted.has(String(f.getId()))) source.removeFeature(f)
  }
  for (const spec of specs) {
    const existing = source.getFeatureById(spec.id)
    if (existing) {
      const geom = existing.getGeometry()!
      if (JSON.stringify(geom.getCoordinates()) !== JSON.stringify(spec.coords)) {
        geom.setCoordinates(spec.coords)
      }
      for (const [k, v] of Object.entries(spec.props ?? {})) {
        if (JSON.stringify(existing.get(k)) !== JSON.stringify(v)) existing.set(k, v)
      }
    } else {
      const f = new Feature<SimpleGeometry>(create(spec.coords))
      f.setId(spec.id)
      if (spec.props) f.setProperties(spec.props)
      source.addFeature(f)
    }
  }
}
