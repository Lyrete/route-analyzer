import type { ComponentProps, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** A tooltip on `children` (one element, e.g. a button). */
export function Tip({
  label,
  side,
  children,
}: {
  label: ReactNode
  side?: ComponentProps<typeof TooltipContent>['side']
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}
