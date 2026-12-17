import { FlagIcon, HandIcon, RouteIcon, RulerIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CoursePanel } from '@/components/CoursePanel'
import { LegPanel } from '@/components/LegPanel'
import { MapControls } from '@/components/MapControls'
import { MapInfoPanel } from '@/components/MapInfoPanel'
import { MapOverlay } from '@/components/MapOverlay'
import { MeasurePanel } from '@/components/MeasurePanel'
import { ScalePrompt } from '@/components/ScalePrompt'
import { ScaleSettings } from '@/components/ScaleSettings'
import { PrivacyInfo } from '@/components/PrivacyInfo'
import { SupportLink } from '@/components/SupportLink'
import { ThemeToggle } from '@/components/ThemeToggle'
import { UploadButton } from '@/components/UploadButton'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useUndoRedoShortcuts } from '@/hooks/useUndoRedoShortcuts'
import { DevReloadButton } from '@/dev/DevReloadButton'
import { errorMessage } from '@/lib/utils'
import { openShareLink, SHARE_PREFIX } from '@/share/shareLink'
import { MapView } from '@/map/MapView'
import { setPendingView, snapshotCurrentView } from '@/map/viewHandoff'
import { type Tool, useMapStore } from '@/state/store'

// Dev: restore the last session and keep saving it (survives full reloads).
const devRestored = import.meta.env.DEV
  ? import('./dev/persist').then((m) => m.startDevPersistence())
  : Promise.resolve()

/** The share link last opened, so the same one isn't opened twice (e.g. on remount). */
let openedShareHash: string | null = null
/** A share link is being opened (it briefly leaves the previous viewer). */
let openingShare = false

/** Opens a shared course link (`#share=…`), now and whenever one is pasted into the tab. */
function useShareLinks() {
  useEffect(() => {
    const openFromHash = () => {
      const { hash } = location
      if (!hash.startsWith(SHARE_PREFIX) || hash === openedShareHash) return
      openedShareHash = hash
      // In dev, after the restored session, so the shared course replaces it.
      void devRestored
        .then(() => {
          openingShare = true
          return openShareLink(hash)
        })
        .catch((e: unknown) => useMapStore.setState({ error: errorMessage(e) }))
        .finally(() => {
          openingShare = false
        })
    }
    openFromHash()
    window.addEventListener('hashchange', openFromHash)
    // Another map opened over the shared one: drop the link, so a reload doesn't bring it back.
    const unsubscribe = useMapStore.subscribe((s, prev) => {
      if (openingShare || s.viewOnly || !prev.viewOnly || !location.hash.startsWith(SHARE_PREFIX)) return
      openedShareHash = null
      history.replaceState(null, '', location.pathname + location.search)
    })
    return () => {
      window.removeEventListener('hashchange', openFromHash)
      unsubscribe()
    }
  }, [])
}

export default function App() {
  const page = useMapStore((s) => s.page)
  const tool = useMapStore((s) => s.tool)
  const setTool = useMapStore((s) => s.setTool)
  const openFile = useMapStore((s) => s.openFile)
  const viewOnly = useMapStore((s) => s.viewOnly)
  const [dragging, setDragging] = useState(false)
  // Dev: bumping the key rebuilds the OpenLayers map with the latest (hot-reloaded) code.
  const [mapKey, setMapKey] = useState(0)
  const reloadMap = () => {
    // Carry the view over to the new map.
    setPendingView(snapshotCurrentView(), useMapStore.getState().page)
    useMapStore.getState().setLegFocused(false)
    setMapKey((k) => k + 1)
  }
  useUndoRedoShortcuts()
  useShareLinks()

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
          {!viewOnly && (
            <ToggleGroupItem value="course" aria-label="Course">
              <FlagIcon />
              Course
            </ToggleGroupItem>
          )}
          {!viewOnly && (
            <ToggleGroupItem value="leg" aria-label="Leg">
              <RouteIcon />
              Leg
            </ToggleGroupItem>
          )}
        </ToggleGroup>
        <div className="ml-auto flex items-center gap-2">
          {import.meta.env.DEV && page && <DevReloadButton onReload={reloadMap} />}
          {page && <UploadButton />}
          <ThemeToggle />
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
          <div className="absolute bottom-3 left-3 flex items-center gap-2">
            <PrivacyInfo />
            {/* Not needed while developing. */}
            {!import.meta.env.DEV && <SupportLink />}
          </div>
          <MapOverlay />
          {dragging && (
            <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-lg border-2 border-dashed border-primary/60 bg-background/60 text-sm font-medium">
              Drop to open
            </div>
          )}
        </main>
        <aside className="flex w-80 shrink-0 flex-col gap-5 overflow-y-auto border-l p-4">
          <MapInfoPanel />
          {!viewOnly && (
            <>
              <ScaleSettings />
              <Separator />
            </>
          )}
          <CoursePanel />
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
