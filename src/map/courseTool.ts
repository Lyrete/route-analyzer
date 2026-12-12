import Feature from 'ol/Feature.js'
import type MapBrowserEvent from 'ol/MapBrowserEvent.js'
import LineString from 'ol/geom/LineString.js'
import Point from 'ol/geom/Point.js'
import Interaction from 'ol/interaction/Interaction.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Stroke, Style } from 'ol/style.js'
import { trimLine } from '@/geo/leg'
import { OVERPRINT_COLOR } from '@/geo/symbols'
import { type LegStyleContext, overprintSizes, SMOOTH, symbolStyle, withAlpha } from './legLayers'

const GHOST_OPACITY = 0.45

export interface CourseToolOptions extends Pick<LegStyleContext, 'standard' | 'originalScale' | 'targetScale'> {
  /** Course control centres in order. */
  getCourse: () => number[][]
  appendControl: (coord: number[]) => void
  /** Clicks on an existing control (to drag it) don't add one. */
  isOverControl: () => boolean
  isPointerOnMap: () => boolean
}

/**
 * Course tool: each click adds a control to the end of the course. A ghost of the next
 * control (with its leg line) follows the pointer.
 */
export function createCourseTool(opts: CourseToolOptions) {
  let cursor: number[] | null = null

  const previewSource = new VectorSource()
  const previewLayer = new VectorLayer({ source: previewSource, zIndex: 10, ...SMOOTH })

  const render = () => {
    previewSource.clear()
    if (!interaction.getActive() || !cursor || !opts.isPointerOnMap() || opts.isOverControl()) return
    const course = opts.getCourse()
    const last = course[course.length - 1]
    const kind = last ? 'control' : 'start'
    const at = cursor

    const symbol = new Feature(new Point(at))
    symbol.setStyle((_f, resolution) =>
      symbolStyle(kind, overprintSizes(opts), resolution as number, { opacity: GHOST_OPACITY }),
    )
    previewSource.addFeature(symbol)

    if (!last) return
    const line = new Feature(new LineString([last, at]))
    line.setStyle((_f, resolution) => {
      const sizes = overprintSizes(opts)
      // The previous control becomes a numbered circle (or stays the start).
      const fromR = course.length === 1 ? sizes.startRadius : sizes.radius
      const trimmed = trimLine([last, at], fromR, sizes.radius)
      if (trimmed.length < 2) return undefined
      return new Style({
        geometry: new LineString(trimmed),
        stroke: new Stroke({
          color: withAlpha(OVERPRINT_COLOR, GHOST_OPACITY),
          width: Math.max(1, sizes.lineWidth / (resolution as number)),
          lineDash: [6, 4],
        }),
      })
    })
    previewSource.addFeature(line)
  }

  const interaction = new Interaction({
    handleEvent: (event: MapBrowserEvent) => {
      switch (event.type) {
        case 'pointermove':
          cursor = event.coordinate
          render()
          return true
        case 'click':
          if (!opts.isOverControl()) opts.appendControl(event.coordinate)
          return false
        case 'dblclick':
          // Don't zoom: quick clicks place controls.
          return false
        default:
          return true
      }
    },
  })

  interaction.on('change:active', () => {
    if (!interaction.getActive()) cursor = null
    render()
  })

  return {
    interaction,
    previewLayer,
    /** Re-render the preview, e.g. after the course changed or the pointer left the map. */
    refresh: render,
  }
}
