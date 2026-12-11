import { TriangleAlertIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatDistance, formatScale, mmToGround } from '@/geo/scale'
import type { MapKind } from '@/pdf/analyzePage'
import { rasterWarning } from '@/pdf/quality'
import { selectTargetScale, useMapStore } from '@/state/store'

const KIND_LABEL: Record<MapKind, string> = {
  vector: 'Vector',
  raster: 'Raster image',
  mixed: 'Vector + images',
}

export function MapInfoPanel() {
  const fileName = useMapStore((s) => s.fileName)
  const doc = useMapStore((s) => s.doc)
  const pageNumber = useMapStore((s) => s.pageNumber)
  const setPage = useMapStore((s) => s.setPage)
  const pageSizeMm = useMapStore((s) => s.pageSizeMm)
  const analysis = useMapStore((s) => s.analysis)
  const originalScale = useMapStore((s) => s.originalScale)
  const targetScale = useMapStore(selectTargetScale)

  if (!doc || !pageSizeMm || !analysis) return null

  const [w, h] = pageSizeMm
  const warning = rasterWarning(analysis, originalScale, targetScale)

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 truncate text-sm font-semibold" title={fileName ?? undefined}>
          {fileName}
        </h2>
        <Badge className="shrink-0" variant={analysis.kind === 'vector' ? 'secondary' : 'outline'}>{KIND_LABEL[analysis.kind]}</Badge>
      </div>

      {doc.numPages > 1 && (
        <Select value={String(pageNumber)} onValueChange={(v) => void setPage(Number(v))}>
          <SelectTrigger size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: doc.numPages }, (_, i) => (
              <SelectItem key={i} value={String(i + 1)}>
                Page {i + 1} of {doc.numPages}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Page</dt>
        <dd>
          {Math.round(w)} × {Math.round(h)} mm
        </dd>
        <dt className="text-muted-foreground">Area</dt>
        <dd>
          {formatDistance(mmToGround(w, originalScale))} × {formatDistance(mmToGround(h, originalScale))} at{' '}
          {formatScale(originalScale)}
        </dd>
        {analysis.rasterDpi != null && (
          <>
            <dt className="text-muted-foreground">Image</dt>
            <dd>{Math.round(analysis.rasterDpi)} dpi</dd>
          </>
        )}
      </dl>

      {warning && (
        <Alert variant={warning.severity === 'strong' ? 'destructive' : 'default'}>
          <TriangleAlertIcon />
          <AlertTitle>
            {analysis.kind === 'raster' ? 'Map is a raster image' : 'Map contains raster images'}
          </AlertTitle>
          <AlertDescription className="wrap-break-word">
            It can't be scaled freely and may look fuzzy when zoomed in
            {warning.enlarged ? ', especially enlarged to the target scale' : ''}.
            {warning.dpiAtTarget != null && (
              <> Effective resolution at {formatScale(targetScale)}: {Math.round(warning.dpiAtTarget)} dpi.</>
            )}
          </AlertDescription>
        </Alert>
      )}
    </section>
  )
}
