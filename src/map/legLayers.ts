import Feature, { type FeatureLike } from 'ol/Feature.js'
import LineString from 'ol/geom/LineString.js'
import MultiPoint from 'ol/geom/MultiPoint.js'
import Point from 'ol/geom/Point.js'
import type SimpleGeometry from 'ol/geom/SimpleGeometry.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style.js'
import { placeLabels } from '@/geo/labels'
import { routePath, rotatePoint, trimLine } from '@/geo/leg'
import { formatDistance, lineLength, mmToGround } from '@/geo/scale'
import { OVERPRINT, OVERPRINT_COLOR, symbolOnPage } from '@/geo/symbols'
import type { Control, Route } from '@/state/store'

/**
 * Re-render on every frame while zooming / panning. Overprint symbols are sized in paper mm,
 * so otherwise they'd only resize when the zoom ends. Cheap: only a handful of features.
 */
export const SMOOTH = { updateWhileAnimating: true, updateWhileInteracting: true } as const

export interface LegStyleContext {
  originalScale: () => number
  targetScale: () => number
  hoveredRouteId: () => string | null
  /** Control under the pointer (highlighted to show it can be dragged). */
  hoveredControlId: () => string | null
  /** View rotation (labels are placed in screen space). */
  rotation: () => number
}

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

/** Control circle radius and overprint line width in page mm at the current scales. */
export function overprintSizes(ctx: LegStyleContext) {
  const o = ctx.originalScale()
  const t = ctx.targetScale()
  return {
    radius: symbolOnPage(OVERPRINT.controlDiameter / 2, o, t),
    lineWidth: symbolOnPage(OVERPRINT.lineWidth, o, t),
  }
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

function withAlpha(hex: string, alpha: number): string {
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
      const { radius, lineWidth } = overprintSizes(ctx)
      const coords = (feature.getGeometry() as LineString).getCoordinates()
      const trimmed = trimLine(coords, radius, radius)
      if (trimmed.length < 2) return undefined
      return new Style({
        geometry: new LineString(trimmed),
        stroke: new Stroke({ color: OVERPRINT_COLOR, width: Math.max(1, lineWidth / resolution) }),
      })
    },
  })

  // Length labels sit beside their route, clear of every line, control and other label.
  // Placed together in screen pixels; recomputed when the view or the content changes.
  let labelCache: { key: string; positions: Map<string, number[]> } | null = null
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
    ].join('|')
    if (labelCache?.key === key) return labelCache.positions
    const toScreen = (p: number[]) => rotatePoint(p, -rotation).map((v) => v / resolution)
    const toMap = (s: number[]) => rotatePoint([s[0] * resolution, s[1] * resolution], rotation)
    // In list order, so labels don't swap places as routes change.
    const features = routeSource.getFeatures().sort((a, b) => (a.get('order') as number) - (b.get('order') as number))
    const routes = features.map((f) => {
      const coords = (f.getGeometry() as LineString).getCoordinates()
      return { id: String(f.getId()), coords, screen: coords.map(toScreen) }
    })
    const { radius } = overprintSizes(ctx)
    const placed = placeLabels(
      // Hidden when zoomed out so far that labels would cover the leg.
      routes
        .filter((r) => lineLength(r.coords) / resolution > 60)
        .map((r) => ({
          id: r.id,
          path: r.screen,
          width: labelWidth(formatDistance(mmToGround(lineLength(r.coords), ctx.originalScale()))),
          height: LABEL_HEIGHT,
        })),
      {
        lines: legLineSource.getFeatures().map((f) => (f.getGeometry() as LineString).getCoordinates().map(toScreen)),
        circles: controlSource.getFeatures().map((f) => ({
          center: toScreen((f.getGeometry() as Point).getCoordinates()),
          radius: radius / resolution + 2,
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
      if (hovered && coords.length > 2) {
        const handle = routePointStyle(color, 'point')
        handle.setGeometry(new MultiPoint(coords.slice(1, -1)))
        styles.push(handle)
      }
      const at = labelPositions(resolution).get(String(feature.getId()))
      if (at) styles.push(routeLabel(formatDistance(mmToGround(lineLength(coords), ctx.originalScale())), at, color))
      return styles
    },
  })

  const controlLayer = new VectorLayer({
    source: controlSource,
    ...SMOOTH,
    style: (feature: FeatureLike, resolution: number) => {
      const { radius, lineWidth } = overprintSizes(ctx)
      const hovered = ctx.hoveredControlId() === feature.getId()
      return controlStyle(radius / resolution, lineWidth / resolution, 1, hovered)
    },
  })

  /** Updates features in place (by id), so features being dragged or edited stay intact. */
  const sync = (controls: Control[], start: number[] | null, end: number[] | null, routes: Route[]) => {
    syncFeatures(
      controlSource,
      controls.map((c) => ({ id: c.id, coords: c.coord })),
      (coords) => new Point(coords),
    )
    syncFeatures(
      legLineSource,
      start && end ? [{ id: 'leg', coords: [start, end] }] : [],
      (coords) => new LineString(coords),
    )
    syncFeatures(
      routeSource,
      start && end ? routes.map((r) => ({ id: r.id, coords: routePath(start, r.waypoints, end), color: r.color })) : [],
      (coords) => new LineString(coords),
    )
    routes.forEach((r, i) => routeSource.getFeatureById(r.id)?.set('order', i, true))
  }

  const refresh = () => {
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

interface FeatureSpec<C> {
  id: string
  coords: C
  color?: string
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
      if (spec.color && existing.get('color') !== spec.color) existing.set('color', spec.color)
    } else {
      const f = new Feature<SimpleGeometry>(create(spec.coords))
      f.setId(spec.id)
      if (spec.color) f.set('color', spec.color)
      source.addFeature(f)
    }
  }
}
