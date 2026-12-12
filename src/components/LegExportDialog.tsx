import { DownloadIcon, ImageIcon, LoaderCircleIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { renderLegImage } from '@/export/legImage'
import { legRoutes, selectLegEnd, selectLegStart, selectStandard, selectTargetScale, useMapStore } from '@/state/store'

const FILE_NAME = 'leg-analysis.png'

/** "Export" button: shows the leg analysis as an image that can be downloaded. */
export function LegExportDialog() {
  const [open, setOpen] = useState(false)
  const start = useMapStore(selectLegStart)
  const end = useMapStore(selectLegEnd)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="xs" variant="ghost" disabled={!start || !end}>
          <ImageIcon />
          Export
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Export leg</DialogTitle>
          <DialogDescription>The leg runs from the start (bottom) to the finish (top).</DialogDescription>
        </DialogHeader>
        {/* Rendered only while open, so each opening shows the current leg. */}
        {open && <LegImagePreview />}
      </DialogContent>
    </Dialog>
  )
}

type Preview = { status: 'loading' } | { status: 'ready'; url: string } | { status: 'error'; message: string }

function LegImagePreview() {
  const [preview, setPreview] = useState<Preview>({ status: 'loading' })

  useEffect(() => {
    const s = useMapStore.getState()
    const start = selectLegStart(s)
    const end = selectLegEnd(s)
    if (!s.page || !s.pageSizeMm || !start || !end) return
    let url: string | null = null
    let cancelled = false
    renderLegImage({
      page: s.page,
      pageSizeMm: s.pageSizeMm,
      start,
      end,
      routes: legRoutes(s),
      originalScale: s.originalScale,
      targetScale: selectTargetScale(s),
      standard: selectStandard(s),
    })
      .then((canvas) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')))
      .then((blob) => {
        if (cancelled) return
        if (!blob) throw new Error('Could not create the image.')
        url = URL.createObjectURL(blob)
        setPreview({ status: 'ready', url })
      })
      .catch((e: unknown) => {
        if (!cancelled) setPreview({ status: 'error', message: e instanceof Error ? e.message : String(e) })
      })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [])

  return (
    <>
      <div className="flex max-h-[65vh] min-h-48 items-center justify-center overflow-auto rounded-md border bg-muted/40">
        {preview.status === 'loading' && (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircleIcon className="size-4 animate-spin" />
            Rendering…
          </span>
        )}
        {preview.status === 'error' && <span className="text-sm text-destructive">{preview.message}</span>}
        {preview.status === 'ready' && (
          <img src={preview.url} alt="Leg analysis" className="max-h-[65vh] max-w-full object-contain" />
        )}
      </div>
      <DialogFooter>
        <Button asChild={preview.status === 'ready'} disabled={preview.status !== 'ready'}>
          {preview.status === 'ready' ? (
            <a href={preview.url} download={FILE_NAME}>
              <DownloadIcon />
              Download PNG
            </a>
          ) : (
            <span>
              <DownloadIcon />
              Download PNG
            </span>
          )}
        </Button>
      </DialogFooter>
    </>
  )
}
