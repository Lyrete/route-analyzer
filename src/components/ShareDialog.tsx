import { CheckIcon, CopyIcon, Share2Icon } from 'lucide-react'
import { useState } from 'react'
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
import { Input } from '@/components/ui/input'
import { useAsync } from '@/hooks/useAsync'
import { createShareLink } from '@/share/shareLink'
import { useMapStore } from '@/state/store'

/** "Share" button: makes a link with the course, its routes and the map around it. */
export function ShareDialog() {
  const [open, setOpen] = useState(false)
  const canShare = useMapStore((s) => !!s.page && s.controls.length >= 2)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="xs" variant="ghost" disabled={!canShare}>
          <Share2Icon />
          Share
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share course</DialogTitle>
          <DialogDescription>
            Anyone with the link sees the course, its routes and leg heights on an image of the map around it. They can view it, not edit it.
          </DialogDescription>
        </DialogHeader>
        {/* Built only while open, so each opening shares the current course. */}
        {open && <ShareLinkView />}
      </DialogContent>
    </Dialog>
  )
}

function ShareLinkView() {
  const link = useAsync(() => createShareLink(useMapStore.getState()), [])
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)

  const copy = (url: string) =>
    navigator.clipboard.writeText(url).then(
      () => setCopied(true),
      () => setCopyFailed(true),
    )

  if (link.status === 'loading') return <Loading>Creating link…</Loading>
  if (link.status === 'error') return <p className="text-sm text-destructive">{link.message}</p>
  if (copyFailed) return <p className="text-sm text-destructive">Could not copy the link.</p>

  const { url, length } = link.value
  return (
    <>
      <div className="flex flex-col gap-2">
        <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />
        <p className="text-xs text-muted-foreground">
          {Math.round(length / 1024)} KB link. The map is a lower-resolution image of the course area only. Very
          long links can get cut off in some chat apps and emails.
        </p>
      </div>
      <DialogFooter>
        <Button onClick={() => void copy(url)}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </DialogFooter>
    </>
  )
}
