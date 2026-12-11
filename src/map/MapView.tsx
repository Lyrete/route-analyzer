import 'ol/ol.css'
import OlMap from 'ol/Map.js'
import View from 'ol/View.js'
import { defaults as defaultControls } from 'ol/control/defaults.js'
import { defaults as defaultInteractions } from 'ol/interaction/defaults.js'
import Modify from 'ol/interaction/Modify.js'
import Translate, { type TranslateEvent } from 'ol/interaction/Translate.js'
import type LineString from 'ol/geom/LineString.js'
import type Point from 'ol/geom/Point.js'
import ImageLayer from 'ol/layer/Image.js'
import Projection from 'ol/proj/Projection.js'
import type ImageSource from 'ol/source/Image.js'
import { useEffect, useRef } from 'react'
import { formatDistance, lineLength, mmToGround } from '@/geo/scale'
import { selectLegEnd, selectLegStart, selectTargetScale, useMapStore } from '@/state/store'
import { createLegLayers, type LegStyleContext } from './legLayers'
import { createLegTool } from './legTool'
import { createMeasureDraw, createMeasureLayer, type FormatLength } from './measure'
import { createPdfBaseSource, createPdfDetailSource } from './pdfImageSource'
import { type PointerTracker, trackPointerOnMap } from './pointer'

const formatLength: FormatLength = (coords) =>
  formatDistance(mmToGround(lineLength(coords), useMapStore.getState().originalScale))

const store = () => useMapStore.getState()

const legStyleContext: LegStyleContext = {
  originalScale: () => store().originalScale,
  targetScale: () => selectTargetScale(store()),
  hoveredRouteId: () => store().hoveredRouteId,
}

let projectionCounter = 0

export function MapView() {
  const containerRef = useRef<HTMLDivElement>(null)
  const ctx = useRef<{
    map: OlMap
    baseLayer: ImageLayer<ImageSource>
    detailLayer: ImageLayer<ImageSource>
    measure: ReturnType<typeof createMeasureLayer>
    draw: ReturnType<typeof createMeasureDraw>
    leg: ReturnType<typeof createLegLayers>
    legTool: ReturnType<typeof createLegTool>
    modify: Modify
    translate: Translate
    updateModify: () => void
  } | null>(null)

  const page = useMapStore((s) => s.page)
  const pageSizeMm = useMapStore((s) => s.pageSizeMm)
  const tool = useMapStore((s) => s.tool)
  const measurements = useMapStore((s) => s.measurements)
  const originalScale = useMapStore((s) => s.originalScale)
  const analysis = useMapStore((s) => s.analysis)
  const targetScale = useMapStore(selectTargetScale)
  const controls = useMapStore((s) => s.controls)
  const legStart = useMapStore(selectLegStart)
  const legEnd = useMapStore(selectLegEnd)
  const routes = useMapStore((s) => s.routes)
  const hoveredRouteId = useMapStore((s) => s.hoveredRouteId)

  // Create the map once.
  useEffect(() => {
    // Whole page rendered once (no pop-in when panning), with on-demand sharp renders when zoomed past it.
    const baseLayer = new ImageLayer<ImageSource>()
    const detailLayer = new ImageLayer<ImageSource>()
    const measure = createMeasureLayer(formatLength)
    // Assigned once the map exists; tools use it to hide hover previews off the map.
    let pointer: PointerTracker | null = null
    const draw = createMeasureDraw(
      formatLength,
      (coords) => useMapStore.getState().addMeasurement(coords),
      () => pointer?.isOnMap() ?? false,
    )
    draw.draw.setActive(false)

    // Leg comparison: controls, routes and the tool that places / draws them.
    const leg = createLegLayers(legStyleContext)
    const modify = new Modify({ source: leg.routeSource })
    modify.on('modifyend', (e) => {
      for (const f of e.features.getArray()) {
        // Endpoints always follow the controls; keep only the waypoints.
        const coords = (f.getGeometry() as LineString).getCoordinates()
        store().updateRouteWaypoints(String(f.getId()), coords.slice(1, -1))
      }
    })
    const translate = new Translate({ layers: [leg.controlLayer] })
    const onTranslate = (e: TranslateEvent) => {
      for (const f of e.features.getArray()) {
        store().moveControl(String(f.getId()), (f.getGeometry() as Point).getCoordinates())
      }
    }
    translate.on('translating', onTranslate)
    translate.on('translateend', onTranslate)

    const map = new OlMap({
      target: containerRef.current!,
      controls: defaultControls({ attribution: false, rotate: false }),
      interactions: defaultInteractions({ altShiftDragRotate: false, pinchRotate: false }),
    })

    // Route editing is only active when it can't leave a stale vertex marker behind:
    // in the leg tool, not while drawing, and with the pointer on the map (deactivating
    // Modify removes its marker). After a route is drawn it waits for the next move.
    let legDrawing = false
    let movedSinceDraw = true
    const updateModify = () => {
      const active = store().tool === 'leg' && !legDrawing && movedSinceDraw && (pointer?.isOnMap() ?? false)
      if (modify.getActive() !== active) modify.setActive(active)
    }

    const legTool = createLegTool({
      ...legStyleContext,
      getStart: () => selectLegStart(store()),
      getEnd: () => selectLegEnd(store()),
      placeStart: (coord) => store().placeLegControl('start', coord),
      placeEnd: (coord) => store().placeLegControl('end', coord),
      addRoute: (waypoints) => store().addRoute(waypoints),
      isPointerOnMap: () => pointer?.isOnMap() ?? false,
      isOverControl: (e) => map.hasFeatureAtPixel(e.pixel, { layerFilter: (l) => l === leg.controlLayer }),
      onDrawingChange: (drawing) => {
        legDrawing = drawing
        movedSinceDraw = false
        updateModify()
      },
    })
    for (const tool of [legTool.interaction, modify, translate]) tool.setActive(false)

    for (const layer of [baseLayer, detailLayer, ...leg.layers, measure.layer, legTool.previewLayer]) {
      map.addLayer(layer)
    }
    // Later interactions see events first: dragging a control beats editing a route.
    map.addInteraction(draw.draw)
    map.addInteraction(legTool.interaction)
    map.addInteraction(modify)
    map.addInteraction(translate)

    pointer = trackPointerOnMap(map, () => {
      draw.refresh()
      legTool.refresh()
      updateModify()
    })
    map.on('pointermove', () => {
      movedSinceDraw = true
      updateModify()
    })
    ctx.current = { map, baseLayer, detailLayer, measure, draw, leg, legTool, modify, translate, updateModify }

    return () => {
      legTool.dispose()
      draw.dispose()
      pointer?.dispose()
      map.setTarget(undefined)
      ctx.current = null
    }
  }, [])

  // Show the current page.
  useEffect(() => {
    const c = ctx.current
    if (!c) return
    c.legTool.cancel()
    if (!page || !pageSizeMm || !analysis) {
      c.baseLayer.setSource(null)
      c.detailLayer.setSource(null)
      return
    }
    const [w, h] = pageSizeMm
    const extent = [0, 0, w, h]
    const projection = new Projection({ code: `pdf-page-${++projectionCounter}`, units: 'pixels', extent })
    const view = new View({
      projection,
      extent,
      constrainOnlyCenter: true,
      showFullExtent: true,
      enableRotation: false,
      maxResolution: Math.max(w, h) / 100, // whole page in ~100 px
      minResolution: 0.002, // 500 px per paper mm
    })
    c.map.setView(view)
    view.fit(extent, { padding: [24, 24, 24, 24] })

    const base = createPdfBaseSource(page, pageSizeMm, projection)
    c.baseLayer.setSource(base.source)
    // Until the base image is ready, the detail layer covers every zoom level.
    c.detailLayer.setSource(createPdfDetailSource(page, pageSizeMm, projection))
    c.detailLayer.setMaxResolution(Infinity)
    c.detailLayer.setVisible(true)

    let cancelled = false
    base.ready
      .then(() => {
        if (cancelled) return
        // A raster map has nothing sharper to show than its own image.
        const nativePxPerMm = analysis.rasterDpi != null ? analysis.rasterDpi / 25.4 : null
        if (analysis.kind === 'raster' && nativePxPerMm != null && nativePxPerMm <= base.pxPerMm) {
          c.detailLayer.setVisible(false)
        } else {
          // Only render details once the base image would be upscaled on screen.
          c.detailLayer.setMaxResolution(window.devicePixelRatio / base.pxPerMm)
        }
      })
      .catch(() => {
        // Cancelled or failed: keep using the detail layer at all zoom levels.
      })

    return () => {
      cancelled = true
      base.cancel()
    }
  }, [page, pageSizeMm, analysis])

  useEffect(() => {
    const c = ctx.current
    if (!c) return
    if (tool !== 'measure') c.draw.draw.abortDrawing()
    c.draw.draw.setActive(tool === 'measure')
    c.legTool.interaction.setActive(tool === 'leg')
    c.translate.setActive(tool === 'leg')
    c.updateModify()
  }, [tool])

  useEffect(() => {
    ctx.current?.leg.sync(controls, legStart, legEnd, routes)
    ctx.current?.legTool.refresh()
  }, [controls, legStart, legEnd, routes])

  // Symbol sizes and labels depend on the scales; the hovered route is highlighted.
  useEffect(() => {
    ctx.current?.leg.refresh()
    ctx.current?.legTool.refresh()
  }, [originalScale, targetScale, hoveredRouteId])

  useEffect(() => {
    ctx.current?.measure.setMeasurements(measurements)
  }, [measurements])

  // Labels depend on the scale.
  useEffect(() => {
    ctx.current?.measure.layer.changed()
  }, [originalScale])

  return (
    <div
      ref={containerRef}
      className="h-full w-full"
      style={{ cursor: tool === 'measure' || tool === 'leg' ? 'crosshair' : undefined }}
    />
  )
}
