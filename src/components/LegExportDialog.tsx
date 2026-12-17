import { DownloadIcon, ImageIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Loading } from '@/components/Loading'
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
import { useAsync } from '@/hooks/useAsync'
import { canvasToBlob } from '@/lib/canvas'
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

async function renderPng(): Promise<Blob> {
  const s = useMapStore.getState()
  const start = selectLegStart(s)
  const end = selectLegEnd(s)
  if (!s.page || !s.pageSizeMm || !start || !end) throw new Error('Place a leg first.')
  const canvas = await renderLegImage({
    page: s.page,
    pageSizeMm: s.pageSizeMm,
    start,
    end,
    routes: legRoutes(s),
    originalScale: s.originalScale,
    targetScale: selectTargetScale(s),
    standard: selectStandard(s),
  })
  return canvasToBlob(canvas, 'image/png')
}

function LegImagePreview() {
  const png = useAsync(() => renderPng().then((blob) => URL.createObjectURL(blob)), [])
  const url = png.status === 'ready' ? png.value : null
  useEffect(() => (url ? () => URL.revokeObjectURL(url) : undefined), [url])

  return (
    <>
      <div className="flex max-h-[65vh] min-h-48 items-center justify-center overflow-auto rounded-md border bg-muted/40">
        {png.status === 'loading' && <Loading>Rendering…</Loading>}
        {png.status === 'error' && <span className="text-sm text-destructive">{png.message}</span>}
        {url && <img src={url} alt="Leg analysis" className="max-h-[65vh] max-w-full object-contain" />}
      </div>
      <DialogFooter>
        <Button asChild={!!url} disabled={!url}>
          {url ? (
            <a href={url} download={FILE_NAME}>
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
