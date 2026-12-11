import { RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { setPendingView, snapshotCurrentView } from '@/map/viewHandoff'
import { useMapStore } from '@/state/store'

/**
 * Dev only: rebuilds the OpenLayers map (layers, styles, interactions) so code changes that
 * hot reloading can't apply to the running map show up. Everything drawn lives in the
 * store and is kept; the current view is carried over.
 */
export function DevReloadButton({ onReload }: { onReload: () => void }) {
  const reload = () => {
    setPendingView(snapshotCurrentView(), useMapStore.getState().page)
    useMapStore.getState().setLegFocused(false)
    onReload()
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="sm" variant="outline" className="border-dashed" onClick={reload}>
          <RefreshCwIcon />
          Reload map
        </Button>
      </TooltipTrigger>
      <TooltipContent>Dev: rebuild the map with the latest code, keeping everything drawn</TooltipContent>
    </Tooltip>
  )
}
