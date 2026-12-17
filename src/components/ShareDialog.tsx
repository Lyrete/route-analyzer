import { CheckIcon, CopyIcon, LoaderCircleIcon, Share2Icon } from 'lucide-react'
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
import { Input } from '@/components/ui/input'
import { createShareLink, type ShareLink } from '@/share/shareLink'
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

type State = { status: 'loading' } | { status: 'ready'; link: ShareLink } | { status: 'error'; message: string }

function ShareLinkView() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let cancelled = false
    createShareLink(useMapStore.getState())
      .then((link) => !cancelled && setState({ status: 'ready', link }))
      .catch((e: unknown) => {
        if (!cancelled) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) })
      })
    return () => {
      cancelled = true
    }
  }, [])

  const copy = (url: string) =>
    navigator.clipboard.writeText(url).then(
      () => setCopied(true),
      () => setState({ status: 'error', message: 'Could not copy the link.' }),
    )

  if (state.status === 'loading') {
    return (
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircleIcon className="size-4 animate-spin" />
        Creating link…
      </span>
    )
  }
  if (state.status === 'error') return <p className="text-sm text-destructive">{state.message}</p>

  const { url, length } = state.link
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
