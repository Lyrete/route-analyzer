import { HandIcon, LoaderCircleIcon, RouteIcon, RulerIcon } from 'lucide-react'
import { useState } from 'react'
import { LegPanel } from '@/components/LegPanel'
import { MapControls } from '@/components/MapControls'
import { MapInfoPanel } from '@/components/MapInfoPanel'
import { MeasurePanel } from '@/components/MeasurePanel'
import { ScalePrompt } from '@/components/ScalePrompt'
import { ScaleSettings } from '@/components/ScaleSettings'
import { UploadButton } from '@/components/UploadButton'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useUndoRedoShortcuts } from '@/hooks/useUndoRedoShortcuts'
import { DevReloadButton } from '@/dev/DevReloadButton'
import { MapView } from '@/map/MapView'
import { type Tool, useMapStore } from '@/state/store'

export default function App() {
  const page = useMapStore((s) => s.page)
  const loading = useMapStore((s) => s.loading)
  const error = useMapStore((s) => s.error)
  const tool = useMapStore((s) => s.tool)
  const setTool = useMapStore((s) => s.setTool)
  const openFile = useMapStore((s) => s.openFile)
  const [dragging, setDragging] = useState(false)
  // Dev: bumping the key rebuilds the OpenLayers map with the latest (hot-reloaded) code.
  const [mapKey, setMapKey] = useState(0)
  useUndoRedoShortcuts()

  return (
    <div className="flex h-svh flex-col">
      <header className="flex h-12 items-center gap-4 border-b px-4">
        <h1 className="font-heading text-sm font-semibold">Route Analyzer</h1>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={tool}
          disabled={!page}
          onValueChange={(v) => v && setTool(v as Tool)}
        >
          <ToggleGroupItem value="pan" aria-label="Pan">
            <HandIcon />
            Pan
          </ToggleGroupItem>
          <ToggleGroupItem value="measure" aria-label="Measure">
            <RulerIcon />
            Measure
          </ToggleGroupItem>
          <ToggleGroupItem value="leg" aria-label="Leg">
            <RouteIcon />
            Leg
          </ToggleGroupItem>
        </ToggleGroup>
        <div className="ml-auto flex items-center gap-2">
          {import.meta.env.DEV && page && <DevReloadButton onReload={() => setMapKey((k) => k + 1)} />}
          <UploadButton />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <main
          className="relative flex-1 bg-muted/40"
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            const file = e.dataTransfer.files[0]
            if (file) void openFile(file)
          }}
        >
          <MapView key={mapKey} />
          <MapControls />
          {!page && !loading && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-muted-foreground">
              {error ? (
                <span className="text-destructive">Could not open the PDF: {error}</span>
              ) : (
                'Drop a PDF map here, or use Upload map.'
              )}
            </div>
          )}
          {loading && (
            <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 rounded-md bg-background/90 px-2 py-1 text-xs shadow-sm">
              <LoaderCircleIcon className="size-3.5 animate-spin" />
              Loading…
            </div>
          )}
          {dragging && (
            <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-lg border-2 border-dashed border-primary/60 bg-background/60 text-sm font-medium">
              Drop to open
            </div>
          )}
        </main>
        <aside className="flex w-80 shrink-0 flex-col gap-5 overflow-y-auto border-l p-4">
          <MapInfoPanel />
          <ScaleSettings />
          <Separator />
          <LegPanel />
          <Separator />
          <MeasurePanel />
        </aside>
      </div>
      <ScalePrompt />
    </div>
  )
}
