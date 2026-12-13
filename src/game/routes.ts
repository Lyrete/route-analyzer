import type { RoutesFile } from './legs'

/** The routes file that goes with a map PDF: `map.pdf` → `map.routes.json`. */
export const routesFileName = (mapFile: string) => `${mapFile.replace(/\.pdf$/i, '')}.routes.json`

/** A map's route choices from `public/game-maps/`; none if the file is missing. */
export async function loadRoutes(mapFile: string): Promise<RoutesFile> {
  const res = await fetch(`/game-maps/${routesFileName(mapFile)}`, { cache: 'no-store' })
  // The dev server answers a missing file with the app page.
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) return {}
  return (await res.json()) as RoutesFile
}
