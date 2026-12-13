import type { Coord } from '@/geo/leg'
import { groundToMm, lineLength, mmToGround } from '@/geo/scale'
import { cellCentre, type TerrainGrid, toCell } from './grid'
import { applyFixes, fixLinks, type RoutingFixes } from './fixes'
import { costGrid, findPath, type CostGrid, type Link, segmentCost, smoothPath, snap } from './pathfind'
import { THIN_BARRIER_PENALTY_M } from './terrain'
import { underpassLinks } from './underpass'

/** Routes keep about this far (metres) from walls and impassable ground where there is room. */
const WALL_BUFFER_M = 2
/** Running right next to a wall costs this much more, falling to nothing at the buffer's edge. */
const WALL_BUFFER_PENALTY = 0.3
/** Controls snap to ground from which at least this much (square page mm) can be reached. */
const SNAP_MIN_REACH_MM2 = 4

export interface RoutingMap {
  grid: TerrainGrid
  costs: CostGrid
  links: Link[]
  /** Map scale (for metres). */
  scale: number
}

/** Prepares a terrain grid for routing many legs: applies the fixes and builds the costs. */
export function prepareRouting(grid: TerrainGrid, scale: number, fixes?: RoutingFixes): RoutingMap {
  if (fixes) applyFixes(grid, fixes)
  const penalty = groundToMm(THIN_BARRIER_PENALTY_M, scale) * grid.pxPerMm
  const buffer = { cells: groundToMm(WALL_BUFFER_M, scale) * grid.pxPerMm, penalty: WALL_BUFFER_PENALTY }
  const costs = costGrid(grid, penalty, buffer)
  const links = [...underpassLinks(grid, costs, grid.underpasses ?? []), ...(fixes ? fixLinks(grid, costs, fixes) : [])]
  return { grid, costs, links, scale }
}

export interface AutoRoute {
  /** Points between the controls (page mm), like hand-drawn routes. */
  waypoints: Coord[]
  /** Ground length in metres, control centre to control centre. */
  lengthM: number
  /** Equivalent running distance on paved ground (metres): what the route is optimised for. */
  costM: number
}

/**
 * The fastest route between two controls, or null if they aren't connected. Controls snap to
 * passable ground within `snapRadiusMm` (circle centres can sit on a wall or a building corner).
 */
export function autoroute(map: RoutingMap, start: Coord, end: Coord, snapRadiusMm: number): AutoRoute | null {
  const { grid, costs, links, scale } = map
  const [sx, sy] = toCell(grid, start)
  const [ex, ey] = toCell(grid, end)
  const radius = snapRadiusMm * grid.pxPerMm
  const minReach = SNAP_MIN_REACH_MM2 * grid.pxPerMm * grid.pxPerMm
  const from = snap(costs, sx, sy, radius, minReach)
  const to = snap(costs, ex, ey, radius, minReach)
  if (from == null || to == null) return null
  const path = findPath(costs, from, to, links)
  if (!path) return null
  // A control centre can sit on a wall or a building corner: then the route has to start from
  // the open cell it snapped to, or the line from the centre would cut through the wall.
  const kept = smoothPath(costs, path)
  const centre = (p: Coord) => {
    const [x, y] = toCell(grid, p)
    return Math.floor(y) * grid.width + Math.floor(x)
  }
  if (kept.length > 2 && Number.isFinite(segmentCost(costs, centre(start), kept[1]))) kept.shift()
  if (kept.length > 2 && Number.isFinite(segmentCost(costs, kept[kept.length - 2], centre(end)))) kept.pop()
  if (kept.length === 2 && Number.isFinite(segmentCost(costs, centre(start), centre(end)))) kept.length = 0
  const waypoints = kept.map((c) => cellCentre(grid, c).map((v) => Math.round(v * 100) / 100))
  return {
    waypoints,
    lengthM: mmToGround(lineLength([start, ...waypoints, end]), scale),
    costM: mmToGround(path.costs[path.costs.length - 1] / grid.pxPerMm, scale),
  }
}

export type { RoutingFixes, RoutingFixesFile } from './fixes'
export { emptyFixes } from './fixes'
export type { TerrainGrid } from './grid'
