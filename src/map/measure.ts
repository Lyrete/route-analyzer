import Feature from 'ol/Feature.js'
import type { FeatureLike } from 'ol/Feature.js'
import LineString from 'ol/geom/LineString.js'
import Point from 'ol/geom/Point.js'
import Draw from 'ol/interaction/Draw.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style.js'
import type { Measurement } from '@/state/store'

const COLOR = '#e11d48'

const haloStroke = new Stroke({ color: 'rgba(255,255,255,0.85)', width: 5 })
const lineStroke = new Stroke({ color: COLOR, width: 2 })
const vertex = new Style({
  image: new Circle({ radius: 3, fill: new Fill({ color: COLOR }), stroke: new Stroke({ color: 'white', width: 1 }) }),
})

function labelStyle(text: string, at: number[]): Style {
  return new Style({
    geometry: new Point(at),
    text: new Text({
      text,
      font: '600 12px "Geist Variable", sans-serif',
      fill: new Fill({ color: 'white' }),
      backgroundFill: new Fill({ color: COLOR }),
      padding: [2, 4, 1, 4],
      offsetY: -14,
    }),
  })
}

/** Styles for a polyline drawn from `coords` (not necessarily the feature's own geometry). */
function lineStyles(coords: number[][], label: string): Style[] {
  const geometry = new LineString(coords)
  const styles = [new Style({ geometry, stroke: haloStroke }), new Style({ geometry, stroke: lineStroke })]
  for (const c of coords) {
    styles.push(new Style({ geometry: new Point(c), image: vertex.getImage()! }))
  }
  if (coords.length > 1) styles.push(labelStyle(label, coords[coords.length - 1]))
  return styles
}

/** `formatLength` turns a polyline (page mm) into a display label. */
export type FormatLength = (coords: number[][]) => string

export function createMeasureLayer(formatLength: FormatLength) {
  const source = new VectorSource<Feature<LineString>>()
  const layer = new VectorLayer({
    source,
    style: (feature: FeatureLike) => {
      const coords = (feature.getGeometry() as LineString).getCoordinates()
      const index = feature.get('index') as number
      return lineStyles(coords, `${index}. ${formatLength(coords)}`)
    },
  })

  const setMeasurements = (measurements: Measurement[]) => {
    source.clear()
    source.addFeatures(
      measurements.map((m, i) => {
        const f = new Feature(new LineString(m.coords))
        f.setId(m.id)
        f.set('index', i + 1)
        return f
      }),
    )
  }

  return { layer, setMeasurements }
}

/**
 * Line drawing interaction with a live length label. Double-click finishes, Esc cancels.
 * While the pointer is off the map, the parts that follow the cursor (cursor marker and
 * the segment to it) are hidden; points already placed stay, and drawing resumes on return.
 */
export function createMeasureDraw(
  formatLength: FormatLength,
  onFinish: (coords: number[][]) => void,
  isPointerOnMap: () => boolean,
) {
  const draw = new Draw({
    type: 'LineString',
    style: (feature: FeatureLike) => {
      const geom = feature.getGeometry()
      const onMap = isPointerOnMap()
      if (geom instanceof LineString) {
        // The sketch line's last coordinate is the one following the cursor.
        const coords = onMap ? geom.getCoordinates() : geom.getCoordinates().slice(0, -1)
        return lineStyles(coords, formatLength(coords))
      }
      // The cursor marker.
      return onMap ? vertex : undefined
    },
  })

  draw.on('drawend', (e) => {
    const coords = (e.feature.getGeometry() as LineString).getCoordinates()
    onFinish(coords)
  })

  const onKey = (e: KeyboardEvent) => {
    if (!draw.getActive()) return
    const target = e.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
    if (e.key === 'Escape') draw.abortDrawing()
    else if (e.key === 'Backspace') draw.removeLastPoint()
  }
  window.addEventListener('keydown', onKey)

  return {
    draw,
    /** Re-style the sketch, e.g. after the pointer entered or left the map. */
    refresh: () => draw.getOverlay().changed(),
    dispose: () => window.removeEventListener('keydown', onKey),
  }
}
