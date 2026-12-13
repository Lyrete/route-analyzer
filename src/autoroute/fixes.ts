import type { Coord } from '@/geo/leg'
import { lineLength } from '@/geo/scale'
import { type TerrainGrid, toCell } from './grid'
import { type CostGrid, type Link, snap } from './pathfind'
import { fillRings, strokeLines } from './rasterize'
import { Terrain } from './terrain'

/** Manual corrections to a map page's detected terrain. */
export interface RoutingFixes {
  /** Lines that can't be crossed. */
  barriers: Coord[][]
  /**
   * Connections between their two ends that ignore what lies between: bridges, tunnels,
   * stairs. A bridge doesn't open the road beneath it.
   */
  links: { path: Coord[]; cost?: number; oneWay?: boolean }[]
  /** Areas whose detected terrain is wrong. */
  areas: { polygon: Coord[]; terrain: 'passable' | 'impassable' }[]
}

/** A map's routing fixes file: fixes by page number. */
export type RoutingFixesFile = Record<string, RoutingFixes>

export const emptyFixes = (): RoutingFixes => ({ barriers: [], links: [], areas: [] })

/** Drawn barriers are this wide (page mm), as the admin draws them (an out-of-bounds boundary). */
const BARRIER_WIDTH_MM = 0.7
/** Link ends snap to passable ground this close (page mm). */
const LINK_SNAP_MM = 1.5

const flat = (g: TerrainGrid, points: readonly Coord[]) => points.flatMap((p) => toCell(g, p))

/** Draws area overrides, then barriers, into the grid. */
export function applyFixes(grid: TerrainGrid, fixes: RoutingFixes) {
  const { width, height, cells } = grid
  const paint = (t: Terrain) => (y: number, x0: number, x1: number) => cells.fill(t, y * width + x0, y * width + x1)
  for (const area of fixes.areas) {
    fillRings([flat(grid, area.polygon)], false, width, height, paint(area.terrain === 'passable' ? Terrain.Paved : Terrain.Impassable))
  }
  for (const line of fixes.barriers) {
    strokeLines([{ points: flat(grid, line), closed: false }], BARRIER_WIDTH_MM * grid.pxPerMm, width, height, paint(Terrain.Impassable), 2)
  }
}

/** Path-finding links for the fixes' links whose ends reach passable ground. */
export function fixLinks(grid: TerrainGrid, costs: CostGrid, fixes: RoutingFixes): Link[] {
  return fixes.links.flatMap((l) => {
    if (l.path.length < 2) return []
    const [ax, ay] = toCell(grid, l.path[0])
    const [bx, by] = toCell(grid, l.path[l.path.length - 1])
    const from = snap(costs, ax, ay, LINK_SNAP_MM * grid.pxPerMm)
    const to = snap(costs, bx, by, LINK_SNAP_MM * grid.pxPerMm)
    if (from == null || to == null) return []
    return [{ from, to, cost: lineLength(l.path) * grid.pxPerMm * (l.cost ?? 1), oneWay: !!l.oneWay }]
  })
}
