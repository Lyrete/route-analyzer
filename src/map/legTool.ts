import Feature from 'ol/Feature.js'
import type MapBrowserEvent from 'ol/MapBrowserEvent.js'
import LineString from 'ol/geom/LineString.js'
import Point from 'ol/geom/Point.js'
import Interaction from 'ol/interaction/Interaction.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Stroke, Style } from 'ol/style.js'
import { formatDistance, lineLength, mmToGround } from '@/geo/scale'
import { controlStyle, type LegStyleContext, overprintSizes, routeLabel } from './legLayers'

const PREVIEW_COLOR = '#334155'
/** Clicks closer than this (screen px) to the previous point are ignored (double-click repeats). */
const DUPLICATE_PX = 4

export interface LegToolOptions extends LegStyleContext {
  getStart: () => number[] | null
  getEnd: () => number[] | null
  placeStart: (coord: number[]) => void
  placeEnd: (coord: number[]) => void
  addRoute: (waypoints: number[][]) => void
  isPointerOnMap: () => boolean
  /** Hit test for existing controls (so hovering them shows a move cursor). */
  isOverControl: (event: MapBrowserEvent) => boolean
  onDrawingChange: (drawing: boolean) => void
}

/**
 * Leg tool: the first clicks place the start and end controls; after that, clicks draw a
 * route from the start control. Clicking inside the end control or double-clicking finishes
 * the route. Esc cancels, Backspace removes the last point.
 */
export function createLegTool(opts: LegToolOptions) {
  let drawing = false
  let waypoints: number[][] = []
  let cursor: number[] | null = null

  const previewSource = new VectorSource()
  const previewLayer = new VectorLayer({ source: previewSource, zIndex: 10 })

  const setDrawing = (value: boolean) => {
    if (drawing === value) return
    drawing = value
    opts.onDrawingChange(value)
  }

  const reset = () => {
    setDrawing(false)
    waypoints = []
    render()
  }

  const finish = () => {
    opts.addRoute(waypoints)
    reset()
  }

  const insideCircle = (coord: number[], centre: number[] | null) => {
    if (!centre) return false
    return Math.hypot(coord[0] - centre[0], coord[1] - centre[1]) <= overprintSizes(opts).radius
  }

  const render = () => {
    previewSource.clear()
    const onMap = opts.isPointerOnMap()
    const start = opts.getStart()
    const end = opts.getEnd()
    const { radius, lineWidth } = overprintSizes(opts)

    // Ghost control at the cursor while placing controls.
    if ((!start || !end) && onMap && cursor) {
      const f = new Feature(new Point(cursor))
      f.setStyle((_f, resolution) => controlStyle(radius / resolution, lineWidth / resolution, 0.45))
      previewSource.addFeature(f)
      return
    }
    if (!drawing || !start) return

    const coords = [start, ...waypoints]
    if (onMap && cursor) coords.push(cursor)
    if (coords.length < 2) return
    const f = new Feature(new LineString(coords))
    const length = formatDistance(mmToGround(lineLength(coords), opts.originalScale()))
    f.setStyle([
      new Style({ stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 5 }) }),
      new Style({ stroke: new Stroke({ color: PREVIEW_COLOR, width: 2, lineDash: [6, 4] }) }),
      routeLabel(length, coords[coords.length - 1], PREVIEW_COLOR),
    ])
    previewSource.addFeature(f)
  }

  const isDuplicate = (coord: number[], resolution: number) => {
    const last = waypoints[waypoints.length - 1]
    return !!last && Math.hypot(coord[0] - last[0], coord[1] - last[1]) / resolution < DUPLICATE_PX
  }

  const handleClick = (coord: number[], resolution: number) => {
    const start = opts.getStart()
    const end = opts.getEnd()
    if (!start) return opts.placeStart(coord)
    if (!end) return opts.placeEnd(coord)

    if (!drawing) {
      // Starting a route: clicks on the end control don't start one.
      if (insideCircle(coord, end)) return
      setDrawing(true)
      if (!insideCircle(coord, start)) waypoints = [coord]
      return render()
    }
    if (insideCircle(coord, end)) return finish()
    if (waypoints.length === 0 && insideCircle(coord, start)) return
    if (isDuplicate(coord, resolution)) return
    waypoints = [...waypoints, coord]
    render()
  }

  const interaction = new Interaction({
    handleEvent: (event: MapBrowserEvent) => {
      const map = event.map!
      const resolution = map.getView().getResolution() ?? 1
      switch (event.type) {
        case 'pointermove':
          cursor = event.coordinate
          map.getViewport()?.style.setProperty('cursor', !drawing && opts.isOverControl(event) ? 'move' : '')
          render()
          return true
        case 'click':
          handleClick(event.coordinate, resolution)
          return false
        case 'dblclick':
          // The clicks of the double-click were already handled; finish and don't zoom.
          if (drawing) finish()
          return false
        default:
          return true
      }
    },
  })

  interaction.on('change:active', () => {
    if (!interaction.getActive()) {
      reset()
      cursor = null
      interaction.getMap()?.getViewport()?.style.removeProperty('cursor')
    }
  })

  const onKey = (e: KeyboardEvent) => {
    if (!interaction.getActive() || !drawing) return
    const target = e.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
    if (e.key === 'Escape') reset()
    else if (e.key === 'Backspace') {
      if (waypoints.length === 0) reset()
      else {
        waypoints = waypoints.slice(0, -1)
        render()
      }
    }
  }
  window.addEventListener('keydown', onKey)

  return {
    interaction,
    previewLayer,
    /** Re-render the preview, e.g. after the pointer entered or left the map. */
    refresh: render,
    cancel: reset,
    dispose: () => window.removeEventListener('keydown', onKey),
  }
}
