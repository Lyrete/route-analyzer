import { LoaderCircleIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** A spinner with a short text, e.g. "Rendering…". */
export function Loading({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('flex items-center gap-2 text-sm text-muted-foreground', className)}>
      <LoaderCircleIcon className="size-4 animate-spin text-muted-foreground" />
      {children}
    </span>
  )
}
