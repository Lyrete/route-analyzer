import Feature, { type FeatureLike } from 'ol/Feature.js'
import LineString from 'ol/geom/LineString.js'
import Point from 'ol/geom/Point.js'
import type SimpleGeometry from 'ol/geom/SimpleGeometry.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style.js'
import { midpoint, routePath, trimLine } from '@/geo/leg'
import { formatDistance, lineLength, mmToGround } from '@/geo/scale'
import { OVERPRINT, OVERPRINT_COLOR, symbolOnPage } from '@/geo/symbols'
import type { Control, Route } from '@/state/store'

export interface LegStyleContext {
  originalScale: () => number
  targetScale: () => number
  hoveredRouteId: () => string | null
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

/** Purple control circle; the faint fill makes the whole circle grabbable. */
export function controlStyle(radiusPx: number, lineWidthPx: number, opacity = 1): Style {
  return new Style({
    image: new Circle({
      radius: radiusPx,
      fill: new Fill({ color: 'rgba(255,255,255,0.01)' }),
      stroke: new Stroke({ color: withAlpha(OVERPRINT_COLOR, opacity), width: Math.max(1, lineWidthPx) }),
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
      font: '600 11px "Geist Variable", sans-serif',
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

  const routeLayer = new VectorLayer({
    source: routeSource,
    style: (feature: FeatureLike, resolution: number) => {
      const { radius } = overprintSizes(ctx)
      const coords = (feature.getGeometry() as LineString).getCoordinates()
      const trimmed = trimLine(coords, radius, radius)
      if (trimmed.length < 2) return undefined
      const color = feature.get('color') as string
      const hovered = ctx.hoveredRouteId() === feature.getId()
      const width = hovered ? 4 : 2.5
      const geometry = new LineString(trimmed)
      const styles = [
        new Style({ geometry, stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: width + 3 }) }),
        new Style({ geometry, stroke: new Stroke({ color, width }), zIndex: hovered ? 1 : 0 }),
      ]
      const mid = midpoint(trimmed)
      // Hide labels when zoomed out so far that they would cover the leg.
      if (mid && lineLength(trimmed) / resolution > 60) {
        styles.push(routeLabel(formatDistance(mmToGround(lineLength(coords), ctx.originalScale())), mid, color))
      }
      return styles
    },
  })

  const controlLayer = new VectorLayer({
    source: controlSource,
    style: (_feature: FeatureLike, resolution: number) => {
      const { radius, lineWidth } = overprintSizes(ctx)
      return controlStyle(radius / resolution, lineWidth / resolution)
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
