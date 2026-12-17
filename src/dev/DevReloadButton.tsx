import { RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/Tip'

/**
 * Dev only: rebuilds the OpenLayers map (layers, styles, interactions) so code changes that
 * hot reloading can't apply to the running map show up. `onReload` remounts the map, keeping
 * what's drawn (it lives outside the map).
 */
export function DevReloadButton({ onReload }: { onReload: () => void }) {
  return (
    <Tip label="Dev: rebuild the map with the latest code, keeping everything drawn">
      <Button size="sm" variant="outline" className="border-dashed" onClick={onReload}>
        <RefreshCwIcon />
        Reload map
      </Button>
    </Tip>
  )
}
