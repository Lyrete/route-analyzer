import { FileUpIcon, LoaderCircleIcon } from 'lucide-react'
import { UploadButton } from '@/components/UploadButton'
import { type LoadingStage, useMapStore } from '@/state/store'

const STAGE_TEXT: Record<LoadingStage | 'rendering', string> = {
  opening: 'Opening PDF…',
  analysing: 'Analysing map…',
  rendering: 'Rendering map…',
}

/** Covers the map area: the empty state with the upload button, or a loading indicator. */
export function MapOverlay() {
  const page = useMapStore((s) => s.page)
  const loadingStage = useMapStore((s) => s.loadingStage)
  const rendering = useMapStore((s) => s.rendering)
  const error = useMapStore((s) => s.error)

  const stage = loadingStage ?? (rendering ? 'rendering' : null)

  if (stage) {
    return (
      // Dims (and blocks) a map that is being replaced or isn't drawn yet.
      <div className="absolute inset-0 flex items-center justify-center bg-background/60">
        <div className="flex items-center gap-2.5 rounded-lg border bg-background px-4 py-3 text-sm shadow-sm">
          <LoaderCircleIcon className="size-4 animate-spin text-muted-foreground" />
          {STAGE_TEXT[stage]}
        </div>
      </div>
    )
  }

  if (page) return null

  return (
    <div className="absolute inset-0 flex items-center justify-center p-8">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-muted">
          <FileUpIcon className="size-6 text-muted-foreground" />
        </div>
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-base font-semibold">Open a PDF map</h2>
          <p className="text-sm text-muted-foreground">Drop a file here or choose one.</p>
        </div>
        <UploadButton size="default" variant="default" label="Choose PDF" />
        {error && <p className="text-sm text-destructive">Could not open the PDF: {error}</p>}
      </div>
    </div>
  )
}
