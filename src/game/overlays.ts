import Feature, { type FeatureLike } from 'ol/Feature.js'
import LineString from 'ol/geom/LineString.js'
import Point from 'ol/geom/Point.js'
import Polygon from 'ol/geom/Polygon.js'
import Draw from 'ol/interaction/Draw.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Fill, RegularShape, Stroke, Style } from 'ol/style.js'
import type { Coord } from '@/geo/leg'
import { OVERPRINT_COLOR } from '@/geo/symbols'
import { SMOOTH } from '@/map/legLayers'

/** A shape drawn over the map, e.g. a routing fix. */
export interface LegMapOverlay {
  id: string
  kind: 'barrier' | 'link' | 'passable' | 'impassable'
  /** A line, or a polygon's ring (page mm). */
  coords: Coord[]
  /** Links: drawn with an arrow at the end. */
  oneWay?: boolean
}

const COLORS: Record<LegMapOverlay['kind'], string> = {
  barrier: OVERPRINT_COLOR,
  link: '#0d9488',
  passable: '#16a34a',
  impassable: '#dc2626',
}

const halo = (width: number) => new Stroke({ color: 'rgba(255,255,255,0.85)', width: width + 3 })

/**
 * Barriers are drawn as an out-of-bounds boundary (ISSprOM 708), as thick as the course
 * planners' purple walls on the maps: twice the course line.
 */
const BARRIER_COURSE_LINES = 2

function overlayStyles(feature: FeatureLike, resolution: number, highlightId: string | null, courseLineMm: number): Style[] {
  const kind = feature.get('kind') as LegMapOverlay['kind']
  const color = COLORS[kind]
  const highlighted = feature.getId() === highlightId
  const width = highlighted ? 6 : 3
  if (kind === 'barrier') {
    const w = Math.max(2, (BARRIER_COURSE_LINES * courseLineMm) / resolution)
    const line = new Style({ stroke: new Stroke({ color, width: w, lineCap: 'butt' }) })
    return highlighted ? [new Style({ stroke: halo(w + 4) }), line] : [line]
  }
  if (kind === 'passable' || kind === 'impassable') {
    return [
      new Style({
        fill: new Fill({ color: `${color}40` }),
        stroke: new Stroke({ color, width: width - 1, lineDash: kind === 'passable' ? [6, 4] : undefined }),
      }),
    ]
  }
  const styles = [
    new Style({ stroke: halo(width) }),
    new Style({ stroke: new Stroke({ color, width, lineDash: kind === 'link' ? [8, 5] : undefined }) }),
  ]
  const coords = (feature.getGeometry() as LineString).getCoordinates()
  if (kind === 'link' && feature.get('oneWay') && coords.length > 1) {
    const [x0, y0] = coords[coords.length - 2]
    const [x1, y1] = coords[coords.length - 1]
    styles.push(
      new Style({
        geometry: new Point([x1, y1]),
        image: new RegularShape({
          points: 3,
          radius: 7,
          fill: new Fill({ color }),
          stroke: new Stroke({ color: 'white', width: 1 }),
          // Points up at rotation 0; OpenLayers rotates clockwise, map y points up.
          rotation: Math.PI / 2 - Math.atan2(y1 - y0, x1 - x0),
          rotateWithView: true,
        }),
      }),
    )
  }
  return styles
}

/** `courseLineMm`: the course line's width on the page (barriers are sized from it). */
export function createOverlayLayer(highlightId: () => string | null, courseLineMm: () => number) {
  const source = new VectorSource()
  const layer = new VectorLayer({ source, ...SMOOTH, style: (f, res) => overlayStyles(f, res, highlightId(), courseLineMm()) })
  const sync = (overlays: readonly LegMapOverlay[], faded: boolean) => {
    source.clear()
    source.addFeatures(
      overlays.map((o) => {
        const area = o.kind === 'passable' || o.kind === 'impassable'
        const f = new Feature(area ? new Polygon([o.coords]) : new LineString(o.coords))
        f.setId(o.id)
        f.setProperties({ kind: o.kind, oneWay: !!o.oneWay })
        return f
      }),
    )
    layer.setOpacity(faded ? 0.4 : 1)
  }
  return { layer, sync, refresh: () => layer.changed() }
}

/**
 * Free drawing of a line (double-click finishes) or polygon (click the first point or
 * double-click). Esc cancels, Backspace removes the last point.
 */
export function createFreeDraw(type: 'LineString' | 'Polygon', onDrawn: (coords: Coord[]) => void) {
  const draw = new Draw({ type })
  draw.on('drawend', (e) => {
    const geom = e.feature.getGeometry()
    const coords = geom instanceof Polygon ? geom.getCoordinates()[0] : (geom as LineString).getCoordinates()
    onDrawn(coords.map(([x, y]) => [x, y]))
  })
  const onKey = (e: KeyboardEvent) => {
    if (!draw.getActive()) return
    if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')) return
    if (e.key === 'Escape') draw.abortDrawing()
    else if (e.key === 'Backspace') draw.removeLastPoint()
  }
  window.addEventListener('keydown', onKey)
  return { draw, dispose: () => window.removeEventListener('keydown', onKey) }
}
