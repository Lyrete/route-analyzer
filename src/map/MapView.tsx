import 'ol/ol.css'
import OlMap from 'ol/Map.js'
import View from 'ol/View.js'
import { defaults as defaultControls } from 'ol/control/defaults.js'
import { defaults as defaultInteractions } from 'ol/interaction/defaults.js'
import Modify from 'ol/interaction/Modify.js'
import Translate, { type TranslateEvent } from 'ol/interaction/Translate.js'
import type { FeatureLike } from 'ol/Feature.js'
import type LineString from 'ol/geom/LineString.js'
import type Point from 'ol/geom/Point.js'
import ImageLayer from 'ol/layer/Image.js'
import Projection from 'ol/proj/Projection.js'
import type ImageSource from 'ol/source/Image.js'
import { useEffect, useMemo, useRef } from 'react'
import { controlKind } from '@/geo/course'
import { legUpRotation, rotatedBounds, rotatePoint, routePath } from '@/geo/leg'
import { formatDistance, lineLength, mmToGround } from '@/geo/scale'
import {
  type LegRole,
  legRoutes,
  type MapState,
  selectLegEnd,
  selectLegIds,
  selectLegStart,
  selectStandard,
  selectTargetScale,
  useMapStore,
} from '@/state/store'
import { crossingsKey, useContourStore } from '@/state/contours'
import { createCourseTool } from './courseTool'
import { createLegLayers, type LegStyleContext, overprintSizes, routePointStyle, type SymbolKind, symbolRadius } from './legLayers'
import { createLegTool } from './legTool'
import { createMeasureDraw, createMeasureLayer, type FormatLength } from './measure'
import { createPdfBaseSource, createPdfDetailSource } from './pdfImageSource'
import { type PointerTracker, trackPointerOnMap } from './pointer'
import { getCurrentView, notifyViewChanged, pendingViewFor, setCurrentView } from './viewHandoff'

const formatLength: FormatLength = (coords) =>
  formatDistance(mmToGround(lineLength(coords), useMapStore.getState().originalScale))

const store = () => useMapStore.getState()

/** Map-only hover state (not worth a store update on every pointer move). */
const hover = { controlId: null as string | null }

const legStyleContext: LegStyleContext = {
  standard: () => selectStandard(store()),
  originalScale: () => store().originalScale,
  targetScale: () => selectTargetScale(store()),
  hoveredRouteId: () => store().hoveredRouteId,
  hoveredControlId: () => hover.controlId,
  rotation: () => getCurrentView()?.getRotation() ?? 0,
  // In the leg tool and the viewer the course is faded apart from the selected leg (all of it for the free leg).
  highlightLeg: () => (store().tool === 'leg' || store().viewOnly ? (selectLegIds(store()) ?? NO_LEG) : null),
  crossings: (path) => {
    const s = store()
    const ctx = s.page && { page: s.page, standard: selectStandard(s), originalScale: s.originalScale }
    const result = ctx ? useContourStore.getState().results[crossingsKey(ctx, path)] : undefined
    return typeof result === 'object' ? { points: result.points, ignored: result.ignored.map((i) => i.point) } : null
  },
}

const NO_LEG = { startId: '', endId: '' }

/** Symbol of the selected leg's start or end control. */
function legSymbolKind(s: MapState, role: LegRole): SymbolKind {
  const sel = s.selectedLeg
  if (sel.kind === 'free') return 'free'
  const index = s.controls.findIndex((c) => c.id === (role === 'start' ? sel.startId : sel.endId))
  return controlKind(index, s.controls.length)
}

/** Every control on the map: the course and the free leg. */
const allControls = (s: MapState) => [...s.controls, s.freeLeg.start, s.freeLeg.end].filter((c) => !!c)

/** Screen padding (px) around the leg when it is focused. */
const FOCUS_PADDING = 48
const FOCUS_DURATION = 350

interface ViewState {
  view: View
  center: number[]
  resolution: number
  rotation: number
}

function viewState(view: View): ViewState {
  return { view, center: view.getCenter()!, resolution: view.getResolution()!, rotation: view.getRotation() }
}

/** Whether the view is still where it was put (within half a screen pixel). */
function sameView(a: ViewState, b: ViewState): boolean {
  return (
    a.view === b.view &&
    Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]) < a.resolution / 2 &&
    Math.abs(a.resolution / b.resolution - 1) < 1e-6 &&
    Math.abs(a.rotation - b.rotation) < 1e-6
  )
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
    courseTool: ReturnType<typeof createCourseTool>
    modify: Modify
    translate: Translate
    updateEditing: () => void
    focusLeg: () => void
    unfocusLeg: () => void
  } | null>(null)

  const page = useMapStore((s) => s.page)
  const pageSizeMm = useMapStore((s) => s.pageSizeMm)
  const tool = useMapStore((s) => s.tool)
  const measurements = useMapStore((s) => s.measurements)
  const originalScale = useMapStore((s) => s.originalScale)
  const analysis = useMapStore((s) => s.analysis)
  const targetScale = useMapStore(selectTargetScale)
  const mapStandard = useMapStore((s) => s.mapStandard)
  const controls = useMapStore((s) => s.controls)
  const freeLeg = useMapStore((s) => s.freeLeg)
  const selectedLeg = useMapStore((s) => s.selectedLeg)
  const legStart = useMapStore(selectLegStart)
  const legEnd = useMapStore(selectLegEnd)
  const allRoutes = useMapStore((s) => s.routes)
  const routes = useMemo(
    () => legRoutes({ controls, freeLeg, selectedLeg, routes: allRoutes }),
    [controls, freeLeg, selectedLeg, allRoutes],
  )
  const hoveredRouteId = useMapStore((s) => s.hoveredRouteId)
  const historyVersion = useMapStore((s) => s.historyVersion)
  const legFocused = useMapStore((s) => s.legFocused)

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
    // Route ends sit at the control centres; no vertex marker there (dragging moves the control).
    // Its marker: a filled handle on an existing point (drag it), a hollow one on a line (new point).
    const modify = new Modify({
      source: leg.routeSource,
      style: (feature) => {
        const at = (feature.getGeometry() as Point).getCoordinates()
        const { radius } = overprintSizes(legStyleContext)
        const onControl = allControls(store()).some((c) => Math.hypot(c.coord[0] - at[0], c.coord[1] - at[1]) <= radius)
        if (onControl) return undefined
        const route = (feature.get('features') as FeatureLike[] | undefined)?.[0]
        const color = (route?.get('color') as string | undefined) ?? '#0f172a'
        return routePointStyle(color, feature.get('existing') ? 'grab' : 'add')
      },
    })
    modify.on('modifyend', (e) => {
      for (const f of e.features.getArray()) {
        // Endpoints always follow the controls; keep only the waypoints.
        const coords = (f.getGeometry() as LineString).getCoordinates()
        store().updateRouteWaypoints(String(f.getId()), coords.slice(1, -1))
      }
    })
    // Translate shows grab / grabbing cursors over the controls. A whole drag is one undo step.
    const translate = new Translate({ layers: [leg.controlLayer] })
    const onTranslate = (e: TranslateEvent) => {
      for (const f of e.features.getArray()) {
        store().moveControl(String(f.getId()), (f.getGeometry() as Point).getCoordinates(), { record: false })
      }
    }
    translate.on('translatestart', () => store().checkpoint())
    translate.on('translating', onTranslate)
    translate.on('translateend', onTranslate)

    const map = new OlMap({
      target: containerRef.current!,
      // The rotate control (a north arrow) only shows while the map is rotated (leg focus).
      controls: defaultControls({ attribution: false, rotateOptions: { tipLabel: 'Reset rotation (north up)' } }),
      interactions: defaultInteractions({ altShiftDragRotate: false, pinchRotate: false }),
    })

    let legDrawing = false
    let movedSinceDraw = true

    // Route hovered on the map (the sidebar list sets the same highlight).
    let mapHoveredRoute: string | null = null
    const setMapHoveredRoute = (id: string | null) => {
      if (mapHoveredRoute === id) return
      const previous = mapHoveredRoute
      mapHoveredRoute = id
      // Don't clear a highlight that the sidebar list set.
      if (id || store().hoveredRouteId === previous) store().setHoveredRoute(id)
    }

    const setHoveredControl = (id: string | null) => {
      if (hover.controlId === id) return
      hover.controlId = id
      leg.controlLayer.changed()
      courseTool.refresh()
    }

    // Route editing is only active when it can't leave a stale vertex marker behind:
    // in the leg tool, not while drawing, and with the pointer on the map (deactivating
    // Modify removes its marker). After a route is drawn it waits for the next move.
    // Controls can be dragged in the course tool, and in the leg tool when no route is being drawn.
    const updateEditing = () => {
      const { tool } = store()
      const legTool = tool === 'leg'
      const active = legTool && !legDrawing && movedSinceDraw && (pointer?.isOnMap() ?? false)
      if (modify.getActive() !== active) modify.setActive(active)
      if (!active) setMapHoveredRoute(null)
      const canMove = tool === 'course' || (legTool && !legDrawing)
      if (translate.getActive() !== canMove) translate.setActive(canMove)
      if (!canMove || !(pointer?.isOnMap() ?? false)) setHoveredControl(null)
    }

    const legTool = createLegTool({
      ...legStyleContext,
      getStart: () => selectLegStart(store()),
      getEnd: () => selectLegEnd(store()),
      getRadius: (role) => symbolRadius(legSymbolKind(store(), role), overprintSizes(legStyleContext)),
      placeStart: (coord) => store().placeLegControl('start', coord),
      placeEnd: (coord) => store().placeLegControl('end', coord),
      addRoute: (waypoints) => store().addRoute(waypoints),
      isPointerOnMap: () => pointer?.isOnMap() ?? false,
      onDrawingChange: (drawing) => {
        legDrawing = drawing
        movedSinceDraw = false
        updateEditing()
      },
    })
    const courseTool = createCourseTool({
      ...legStyleContext,
      getCourse: () => store().controls.map((c) => c.coord),
      appendControl: (coord) => store().appendControl(coord),
      isOverControl: () => hover.controlId !== null,
      isPointerOnMap: () => pointer?.isOnMap() ?? false,
    })
    for (const tool of [legTool.interaction, courseTool.interaction, modify, translate]) tool.setActive(false)

    const layers = [baseLayer, detailLayer, ...leg.layers, measure.layer, legTool.previewLayer, courseTool.previewLayer]
    for (const layer of layers) map.addLayer(layer)
    // Later interactions see events first: dragging a control beats editing a route.
    map.addInteraction(draw.draw)
    map.addInteraction(legTool.interaction)
    map.addInteraction(courseTool.interaction)
    map.addInteraction(modify)
    map.addInteraction(translate)

    pointer = trackPointerOnMap(map, () => {
      draw.refresh()
      legTool.refresh()
      courseTool.refresh()
      updateEditing()
      if (!pointer?.isOnMap()) setMapHoveredRoute(null)
    })
    map.on('pointermove', (e) => {
      movedSinceDraw = true
      updateEditing()
      if (translate.getActive()) {
        const id = map.forEachFeatureAtPixel(e.pixel, (f) => String(f.getId()), {
          layerFilter: (l) => l === leg.controlLayer,
        })
        setHoveredControl(id ?? null)
      }
      // Highlight the route under the pointer (and its points) while routes can be edited.
      const routeId =
        modify.getActive() && !hover.controlId
          ? map.forEachFeatureAtPixel(e.pixel, (f) => String(f.getId()), {
              layerFilter: (l) => l === leg.routeLayer,
              hitTolerance: 6,
            })
          : undefined
      setMapHoveredRoute(routeId ?? null)
    })

    // Leg focus: rotate and fit the map so the leg runs from the bottom (start) to the top
    // (finish). Any other change of the view (pan, zoom, north arrow) ends the focus.
    let saved: ViewState | null = null // view to go back to
    let focused: ViewState | null = null // where the focus put the view
    let animating = false

    const endFocusByUser = () => {
      saved = null
      focused = null
      if (store().legFocused) store().setLegFocused(false)
    }

    const focusLeg = () => {
      const view = map.getView()
      const size = map.getSize()
      const s = store()
      const start = selectLegStart(s)
      const end = selectLegEnd(s)
      if (!start || !end || !size || !view.getCenter()) return endFocusByUser()
      const rotation = legUpRotation(start, end)
      const points = [start, end, ...legRoutes(s).flatMap((r) => routePath(start, r.waypoints, end))]
      // Bounds on screen axes: the view rotation turns map vectors by -rotation on screen.
      const [minX, minY, maxX, maxY] = rotatedBounds(points, -rotation)
      const { radius } = overprintSizes(legStyleContext)
      const width = maxX - minX + 2 * radius
      const height = maxY - minY + 2 * radius
      const resolution = Math.max(
        width / Math.max(1, size[0] - 2 * FOCUS_PADDING),
        height / Math.max(1, size[1] - 2 * FOCUS_PADDING),
        view.getMinResolution(),
      )
      const center = rotatePoint([(minX + maxX) / 2, (minY + maxY) / 2], rotation)
      if (!saved) saved = viewState(view)
      animating = true
      view.animate({ center, resolution, rotation, duration: FOCUS_DURATION }, (complete) => {
        animating = false
        // Interrupted by the user (e.g. a wheel zoom): treat it as leaving the focus.
        if (!complete) return endFocusByUser()
        focused = viewState(view)
      })
    }

    const unfocusLeg = () => {
      const view = map.getView()
      const target = saved
      saved = null
      focused = null
      if (animating) view.cancelAnimations()
      if (target && target.view === view) {
        view.animate(
          { center: target.center, resolution: target.resolution, rotation: target.rotation, duration: FOCUS_DURATION },
          // The animated rotation can end a hair off; exactly 0 hides the north arrow again.
          (complete) => complete && view.setRotation(target.rotation),
        )
      }
    }

    map.on('moveend', () => {
      notifyViewChanged()
      if (animating || !focused) return
      if (!sameView(viewState(map.getView()), focused)) endFocusByUser()
    })

    ctx.current = {
      map,
      baseLayer,
      detailLayer,
      measure,
      draw,
      leg,
      legTool,
      courseTool,
      modify,
      translate,
      updateEditing,
      focusLeg,
      unfocusLeg,
    }

    // Crossing ticks appear once the sampling is done.
    const unsubscribeContours = useContourStore.subscribe(() => leg.routeLayer.changed())

    return () => {
      unsubscribeContours()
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
      store().setRendering(false)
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
      // Rotated only by the leg focus (rotate interactions are disabled).
      constrainRotation: false,
      maxResolution: Math.max(w, h) / 100, // whole page in ~100 px
      minResolution: 0.002, // 500 px per paper mm
    })
    c.map.setView(view)
    setCurrentView(view)
    // Labels are placed in screen space.
    view.on('change:rotation', () => c.leg.refresh())
    const restored = pendingViewFor(page)
    if (restored) {
      view.setRotation(restored.rotation)
      view.setResolution(restored.resolution)
      view.setCenter(restored.center)
    } else {
      view.fit(extent, { padding: [24, 24, 24, 24] })
    }

    const base = createPdfBaseSource(page, pageSizeMm, projection)
    store().setRendering(true)
    c.baseLayer.setSource(base.source)
    // Until the base image is ready, the detail layer covers every zoom level.
    c.detailLayer.setSource(createPdfDetailSource(page, pageSizeMm, projection))
    c.detailLayer.setMaxResolution(Infinity)
    c.detailLayer.setVisible(true)

    let cancelled = false
    base.ready
      .finally(() => {
        if (!cancelled) store().setRendering(false)
      })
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
      store().setRendering(false)
    }
  }, [page, pageSizeMm, analysis])

  useEffect(() => {
    const c = ctx.current
    if (!c) return
    if (tool !== 'measure') c.draw.draw.abortDrawing()
    c.draw.draw.setActive(tool === 'measure')
    c.legTool.interaction.setActive(tool === 'leg')
    c.courseTool.interaction.setActive(tool === 'course')
    c.updateEditing()
  }, [tool])

  // Undo / redo replaces the content: drop any route or measurement being drawn.
  useEffect(() => {
    ctx.current?.legTool.cancel()
    ctx.current?.draw.draw.abortDrawing()
  }, [historyVersion])

  useEffect(() => {
    if (legFocused) ctx.current?.focusLeg()
    else ctx.current?.unfocusLeg()
  }, [legFocused])

  // Focus needs both controls (e.g. the leg was cleared or undone).
  useEffect(() => {
    if (legFocused && (!legStart || !legEnd)) useMapStore.getState().setLegFocused(false)
  }, [legFocused, legStart, legEnd])

  // Another leg chosen: drop a route being drawn, and keep a focused view on the new leg.
  useEffect(() => {
    ctx.current?.legTool.cancel()
    if (store().legFocused) ctx.current?.focusLeg()
  }, [selectedLeg])

  useEffect(() => {
    const c = ctx.current
    if (!c) return
    const n = controls.length
    const showFree = tool === 'leg' && selectedLeg.kind === 'free'
    c.leg.sync({
      course: controls.map((ctrl, i) => ({ ...ctrl, kind: controlKind(i, n) })),
      freeControls: showFree ? [freeLeg.start, freeLeg.end].filter((x) => !!x) : [],
      start: legStart,
      end: legEnd,
      routes,
    })
    // Fading depends on the tool and the selected leg.
    c.leg.refresh()
    c.legTool.refresh()
    c.courseTool.refresh()
  }, [controls, freeLeg, selectedLeg, tool, legStart, legEnd, routes])

  // Symbol sizes and labels depend on the scales; the hovered route is highlighted.
  useEffect(() => {
    ctx.current?.leg.refresh()
    ctx.current?.legTool.refresh()
  }, [originalScale, targetScale, mapStandard, hoveredRouteId])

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
      // OL's zoom / rotate buttons only make sense with a map open.
      className={page ? 'h-full w-full' : 'h-full w-full [&_.ol-control]:hidden'}
      style={{ cursor: tool === 'pan' ? undefined : 'crosshair' }}
    />
  )
}
