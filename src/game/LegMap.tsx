import 'ol/ol.css'
import OlMap from 'ol/Map.js'
import View from 'ol/View.js'
import { defaults as defaultControls } from 'ol/control/defaults.js'
import { defaults as defaultInteractions } from 'ol/interaction/defaults.js'
import ImageLayer from 'ol/layer/Image.js'
import Projection from 'ol/proj/Projection.js'
import type ImageSource from 'ol/source/Image.js'
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { type Coord, legUpRotation, rotatedBounds, rotatePoint, routePath } from '@/geo/leg'
import { lineLength } from '@/geo/scale'
import { MAP_STANDARDS, type MapStandardId } from '@/geo/standards'
import { createLegLayers, type LegStyleContext, overprintSizes, symbolRadius } from '@/map/legLayers'
import { createLegTool } from '@/map/legTool'
import { createPdfBaseSource, createPdfDetailSource } from '@/map/pdfImageSource'
import { type PointerTracker, trackPointerOnMap } from '@/map/pointer'
import type { GameMapPage } from './mapPage'
import { createFreeDraw, createOverlayLayer, type LegMapOverlay } from './overlays'

export type { LegMapOverlay } from './overlays'

export interface LegMapRoute {
  id: string
  color: string
  waypoints: Coord[]
  /** Shown beside the route; null = no label. */
  label: string | null
  /** Append the route's length to the label. */
  showLength?: boolean
}

export interface LegMapDrawing {
  /** A route was finished in the end control. */
  onDrawn: (waypoints: Coord[]) => void
  /** A route is being drawn (started, not yet finished or cancelled). */
  onProgress?: (drawing: boolean) => void
  /** Show the length of the route being drawn. */
  showLength: boolean
}

export interface LegMapHandle {
  /** Removes the last point of the route being drawn. */
  undo: () => void
  /** Drops the route being drawn. */
  cancel: () => void
}

export interface LegMapProps {
  page: GameMapPage | null
  scale: number
  standard: MapStandardId
  leg: { start: Coord; end: Coord } | null
  routes: LegMapRoute[]
  /** Route drawn heavier (hovered or picked). */
  highlightId?: string | null
  onHover?: (id: string | null) => void
  /** Makes the routes clickable. */
  onRouteClick?: ((id: string) => void) | null
  /** Lets the user draw a route from the start to the end control. */
  drawing?: LegMapDrawing | null
  /** Shapes drawn over the map (e.g. routing fixes); `highlightId` also applies to them. */
  overlays?: readonly LegMapOverlay[]
  /** Draw the overlays faded. */
  overlaysFaded?: boolean
  /** Free drawing of a line or polygon (replaces route drawing while set). */
  freeDraw?: { type: 'LineString' | 'Polygon'; onDrawn: (coords: Coord[]) => void } | null
  /** Fit the routes, or only the leg (so the frame doesn't hint at the routes). */
  frame: 'routes' | 'leg'
  ref?: Ref<LegMapHandle>
}

/** Screen padding (px) around the leg, and extra room around it (fraction of its length). */
const FIT_PADDING = 48
const FIT_MARGIN = 0.25
const FIT_DURATION = 350
const START_ID = 'leg-start'
const END_ID = 'leg-end'

let projectionCounter = 0

/**
 * A map page turned so a leg runs from the bottom (start) to the top (end), with route lines
 * on it. The course itself is printed on the map, so no controls of our own are drawn.
 */
export function LegMap(props: LegMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  // OpenLayers callbacks are made once; they read the latest props from here.
  const propsRef = useRef(props)
  useLayoutEffect(() => {
    propsRef.current = props
  })
  const ctx = useRef<{
    baseLayer: ImageLayer<ImageSource>
    detailLayer: ImageLayer<ImageSource>
    map: OlMap
    leg: ReturnType<typeof createLegLayers>
    legTool: ReturnType<typeof createLegTool>
    overlays: ReturnType<typeof createOverlayLayer>
    sync: () => void
    fit: () => void
  } | null>(null)

  useImperativeHandle(props.ref, () => ({
    undo: () => ctx.current?.legTool.undo(),
    cancel: () => ctx.current?.legTool.cancel(),
  }))

  useEffect(() => {
    const p = () => propsRef.current
    const baseLayer = new ImageLayer<ImageSource>()
    const detailLayer = new ImageLayer<ImageSource>()
    const map = new OlMap({
      target: containerRef.current!,
      controls: defaultControls({ attribution: false, rotate: false }),
      interactions: defaultInteractions({ altShiftDragRotate: false, pinchRotate: false }),
    })
    const routeById = (id: string) => p().routes.find((r) => r.id === id)
    const context: LegStyleContext = {
      standard: () => MAP_STANDARDS[p().standard],
      originalScale: () => p().scale,
      targetScale: () => p().scale,
      hoveredRouteId: () => p().highlightId ?? null,
      hoveredControlId: () => null,
      rotation: () => map.getView().getRotation(),
      highlightLeg: () => null,
      crossings: () => null,
      routeHandles: false,
      routeLabel: (id, length) => {
        const r = routeById(id)
        if (!r?.label) return null
        return r.showLength ? `${r.label} ${length}` : r.label
      },
    }
    const leg = createLegLayers(context)
    let pointer: PointerTracker | null = null

    const legTool = createLegTool({
      ...context,
      getStart: () => p().leg?.start ?? null,
      getEnd: () => p().leg?.end ?? null,
      getRadius: () => symbolRadius('free', overprintSizes(context)),
      placeStart: () => {},
      placeEnd: () => {},
      addRoute: (waypoints) => p().drawing?.onDrawn(waypoints),
      isPointerOnMap: () => pointer?.isOnMap() ?? false,
      onDrawingChange: (drawing) => p().drawing?.onProgress?.(drawing),
      get showLength() {
        return p().drawing?.showLength ?? true
      },
    })
    legTool.interaction.setActive(false)
    const overlays = createOverlayLayer(
      () => p().highlightId ?? null,
      () => overprintSizes(context).lineWidth,
    )

    for (const layer of [baseLayer, detailLayer, overlays.layer, ...leg.layers, legTool.previewLayer]) map.addLayer(layer)
    map.addInteraction(legTool.interaction)
    pointer = trackPointerOnMap(map, () => {
      legTool.refresh()
      if (!pointer?.isOnMap() && hovered) p().onHover?.((hovered = null))
    })

    const routeAt = (pixel: number[]) =>
      map.forEachFeatureAtPixel(pixel, (f) => String(f.getId()), {
        layerFilter: (l) => l === leg.routeLayer,
        hitTolerance: 8,
      }) ?? null
    let hovered: string | null = null
    map.on('pointermove', (e) => {
      const id = p().onRouteClick ? routeAt(e.pixel) : null
      if (id !== hovered) p().onHover?.((hovered = id))
      // On the viewport, so the container's crosshair (drawing) shows otherwise.
      map.getViewport()!.style.cursor = id ? 'pointer' : ''
    })
    map.on('click', (e) => {
      const id = p().onRouteClick ? routeAt(e.pixel) : null
      if (id) p().onRouteClick?.(id)
    })

    const sync = () => {
      const { leg: l, routes } = p()
      leg.sync({
        course: [],
        freeControls: [],
        start: l?.start ?? null,
        end: l?.end ?? null,
        routes: routes.map((r) => ({ ...r, name: r.id, fromId: START_ID, toId: END_ID })),
      })
      leg.refresh()
      legTool.refresh()
    }

    const fit = () => {
      const view = map.getView()
      const size = map.getSize()
      const { leg: l, routes, frame } = p()
      if (!l || !size || !view.getCenter()) return
      const rotation = legUpRotation(l.start, l.end)
      const margin = FIT_MARGIN * lineLength([l.start, l.end])
      const points =
        frame === 'routes' ? [l.start, l.end, ...routes.flatMap((r) => routePath(l.start, r.waypoints, l.end))] : [l.start, l.end]
      const [minX, minY, maxX, maxY] = rotatedBounds(points, -rotation)
      const width = maxX - minX + 2 * margin
      const height = maxY - minY + 2 * margin
      const resolution = Math.max(
        width / Math.max(1, size[0] - 2 * FIT_PADDING),
        height / Math.max(1, size[1] - 2 * FIT_PADDING),
        view.getMinResolution(),
      )
      const center = rotatePoint([(minX + maxX) / 2, (minY + maxY) / 2], rotation)
      view.animate({ center, resolution, rotation, duration: FIT_DURATION })
    }

    ctx.current = { baseLayer, detailLayer, map, leg, legTool, overlays, sync, fit }
    return () => {
      legTool.dispose()
      pointer?.dispose()
      map.setTarget(undefined)
      ctx.current = null
    }
  }, [])

  // Show the map page.
  const { page } = props
  useEffect(() => {
    const c = ctx.current
    if (!c || !page) return
    const [w, h] = page.sizeMm
    const extent = [0, 0, w, h]
    const projection = new Projection({ code: `leg-map-${++projectionCounter}`, units: 'pixels', extent })
    const view = new View({
      projection,
      extent,
      constrainOnlyCenter: true,
      showFullExtent: true,
      constrainRotation: false,
      maxResolution: Math.max(w, h) / 100,
      minResolution: 0.002,
    })
    c.map.setView(view)
    // Labels are placed in screen space.
    view.on('change:rotation', () => c.leg.refresh())
    view.fit(extent, { padding: [24, 24, 24, 24] })

    const base = createPdfBaseSource(page.page, page.sizeMm, projection)
    c.baseLayer.setSource(base.source)
    // Until the base image is ready, the detail layer covers every zoom level.
    c.detailLayer.setSource(createPdfDetailSource(page.page, page.sizeMm, projection))
    c.detailLayer.setMaxResolution(Infinity)
    let cancelled = false
    base.ready
      .then(() => {
        // Only render details once the base image would be upscaled on screen.
        if (!cancelled) c.detailLayer.setMaxResolution(window.devicePixelRatio / base.pxPerMm)
      })
      .catch(() => {})
    c.sync()
    c.fit()
    return () => {
      cancelled = true
      base.cancel()
    }
  }, [page])

  // A different leg: frame it.
  const legKey = props.leg ? `${props.leg.start.join()}|${props.leg.end.join()}` : ''
  useEffect(() => {
    ctx.current?.sync()
    ctx.current?.fit()
  }, [legKey])

  useEffect(() => {
    ctx.current?.sync()
  }, [props.routes, props.highlightId])

  const { overlays, overlaysFaded = false } = props
  useEffect(() => {
    ctx.current?.overlays.sync(overlays ?? [], overlaysFaded)
  }, [overlays, overlaysFaded])
  useEffect(() => {
    ctx.current?.overlays.refresh()
  }, [props.highlightId])

  const freeDrawType = props.freeDraw?.type ?? null
  useEffect(() => {
    const c = ctx.current
    if (!c || !freeDrawType) return
    const free = createFreeDraw(freeDrawType, (coords) => propsRef.current.freeDraw?.onDrawn(coords))
    c.map.addInteraction(free.draw)
    return () => {
      c.map.removeInteraction(free.draw)
      free.dispose()
    }
  }, [freeDrawType])

  const drawingActive = !!props.drawing && !!props.leg && !freeDrawType
  useEffect(() => {
    ctx.current?.legTool.interaction.setActive(drawingActive)
  }, [drawingActive])

  return (
    <div
      ref={containerRef}
      className={page ? 'h-full w-full' : 'h-full w-full [&_.ol-control]:hidden'}
      style={{ cursor: drawingActive || freeDrawType ? 'crosshair' : undefined }}
    />
  )
}
