import { HeartIcon } from 'lucide-react'

const SUPPORT_URL = 'https://buymeacoffee.com/Lyrete'

/** Small link to the author's Buy Me a Coffee page, at the bottom left of the map area. */
export function SupportLink() {
  return (
    <a
      href={SUPPORT_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="absolute bottom-3 left-3 flex h-9 items-center gap-1.5 rounded-lg border bg-background/95 px-3 text-xs text-muted-foreground shadow-sm transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <HeartIcon className="size-3.5" />
      Support me
    </a>
  )
}
