import { InfoIcon } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

/** Info button with a dialog on how the app handles maps and data. */
export function PrivacyInfo() {
  return (
    <Dialog>
      <DialogTrigger
        aria-label="About your data"
        className="flex size-9 items-center justify-center rounded-lg border bg-background/95 text-muted-foreground shadow-sm transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <InfoIcon className="size-4" />
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>About your data</DialogTitle>
          <DialogDescription>Everything happens in your browser.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p>
            Maps you open are read and analysed on your own device. They are never uploaded anywhere, and there are
            no accounts, cookies or tracking. Nothing about you is collected or stored.
          </p>
          <p>
            To make it easier to keep working on the same map across sessions, this browser remembers a few things
            about maps you've opened: the file name, the scale, and the detected map standard and contour interval.
            The map itself is not stored. Your light or dark theme choice is remembered too.
          </p>
          <p>
            Sharing a course puts the course and a lower-resolution image of the map around it into the link
            itself. Nothing is uploaded, but anyone you give the link to can see them.
          </p>
          <p className="text-muted-foreground">
            This information stays in this browser only. Clearing the site's data in your browser settings removes
            it.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
