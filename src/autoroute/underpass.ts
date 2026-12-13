import type { Coord } from '@/geo/leg'
import { type TerrainGrid, toCell } from './grid'
import type { CostGrid, Link } from './pathfind'

/**
 * Underpasses and tunnels (ISSprOM 512.2): two parallel lines of short black dashes along the
 * sides of a passage under a road, railway or building. The walls and out-of-bounds areas on
 * top are drawn across it, so the passage becomes a link from one end to the other.
 */
export interface Underpass {
  /** The passage's centre line, end to end (page mm). */
  a: Coord
  b: Coord
}

/** A short straight stroke (page mm). */
export interface Dash {
  a: Coord
  b: Coord
}

/** Underpass dashes are this short (page mm); the symbol's are 0.2 mm with 0.2 mm gaps. */
export const UNDERPASS_DASH_MAX_MM = 0.45
/** Lines of dashes this wide (page mm) can be underpass sides (the symbol's are 0.25 mm). */
export const UNDERPASS_LINE_MIN_MM = 0.12
export const UNDERPASS_LINE_MAX_MM = 0.35
/** Dashes of one line are at most this far apart (page mm) and this far off its axis. */
const GAP_MAX_MM = 0.45
const OFF_AXIS_MAX_MM = 0.1
/** A line has at least this many dashes. */
const MIN_DASHES = 3
/** Lines and dashes at most this far from parallel go together (sine of the angle, ~15°). */
const PARALLEL_SIN = 0.26
/** The two sides of a passage are this far apart (page mm). */
const SIDES_MIN_MM = 0.4
const SIDES_MAX_MM = 4
/** The sides overlap at least this much of the shorter one. */
const SIDES_OVERLAP = 0.5

const sub = (a: Coord, b: Coord): Coord => [a[0] - b[0], a[1] - b[1]]
const dot = (a: Coord, b: Coord) => a[0] * b[0] + a[1] * b[1]
const cross = (a: Coord, b: Coord) => a[0] * b[1] - a[1] * b[0]
const unit = (v: Coord): Coord => {
  const l = Math.hypot(v[0], v[1]) || 1
  return [v[0] / l, v[1] / l]
}

interface Line {
  a: Coord
  b: Coord
  u: Coord
  length: number
}

const lineOf = (a: Coord, b: Coord): Line => ({ a, b, u: unit(sub(b, a)), length: Math.hypot(b[0] - a[0], b[1] - a[1]) })

/** Chains dashes lying in a row along their own direction into lines. */
function chainDashes(dashes: readonly Dash[]): Line[] {
  const items = dashes.map((d) => ({
    c: [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2] as Coord,
    u: unit(sub(d.b, d.a)),
    length: Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]),
    d,
  }))
  const parent = items.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const buckets = new Map<string, number[]>()
  const key = (x: number, y: number) => `${x},${y}`
  items.forEach((it, i) => {
    const k = key(Math.floor(it.c[0]), Math.floor(it.c[1]))
    buckets.set(k, [...(buckets.get(k) ?? []), i])
  })
  items.forEach((it, i) => {
    const bx = Math.floor(it.c[0])
    const by = Math.floor(it.c[1])
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const j of buckets.get(key(bx + dx, by + dy)) ?? []) {
          if (j <= i) continue
          const o = items[j]
          if (Math.abs(cross(it.u, o.u)) > PARALLEL_SIN) continue
          const d = sub(o.c, it.c)
          const gap = Math.abs(dot(d, it.u)) - (it.length + o.length) / 2
          if (Math.abs(cross(d, it.u)) <= OFF_AXIS_MAX_MM && gap <= GAP_MAX_MM && gap > -0.05) parent[find(i)] = find(j)
        }
      }
    }
  })
  const groups = new Map<number, typeof items>()
  items.forEach((it, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), it]))
  const lines: Line[] = []
  for (const group of groups.values()) {
    if (group.length < MIN_DASHES) continue
    const u = group[0].u
    const c: Coord = [group.reduce((s, g) => s + g.c[0], 0) / group.length, group.reduce((s, g) => s + g.c[1], 0) / group.length]
    const ts = group.flatMap((g) => [dot(sub(g.d.a, c), u), dot(sub(g.d.b, c), u)])
    const lo = Math.min(...ts)
    const hi = Math.max(...ts)
    lines.push(lineOf([c[0] + lo * u[0], c[1] + lo * u[1]], [c[0] + hi * u[0], c[1] + hi * u[1]]))
  }
  return lines
}

/**
 * Finds underpasses: pairs of parallel dashed lines, from separate dashes (as OCAD exports
 * them) or from lines drawn with a short dash pattern.
 */
export function findUnderpasses(dashes: readonly Dash[], dashedLines: readonly Dash[] = []): Underpass[] {
  const lines = [...chainDashes(dashes), ...dashedLines.map((l) => lineOf(l.a, l.b))]
  const pairs: { i: number; j: number; distance: number }[] = []
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const p = lines[i]
      const q = lines[j]
      if (Math.abs(cross(p.u, q.u)) > PARALLEL_SIN) continue
      const qMid: Coord = [(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2]
      const distance = Math.abs(cross(sub(qMid, p.a), p.u))
      if (distance < SIDES_MIN_MM || distance > SIDES_MAX_MM) continue
      const ta = dot(sub(q.a, p.a), p.u)
      const tb = dot(sub(q.b, p.a), p.u)
      const overlap = Math.min(p.length, Math.max(ta, tb)) - Math.max(0, Math.min(ta, tb))
      if (overlap < SIDES_OVERLAP * Math.min(p.length, q.length)) continue
      pairs.push({ i, j, distance })
    }
  }
  // Each line is the side of one passage: the nearest parallel line.
  pairs.sort((x, y) => x.distance - y.distance)
  const used = new Set<number>()
  const out: Underpass[] = []
  for (const { i, j } of pairs) {
    if (used.has(i) || used.has(j)) continue
    used.add(i)
    used.add(j)
    const p = lines[i]
    const q = lines[j]
    const o: Coord = [(p.a[0] + p.b[0] + q.a[0] + q.b[0]) / 4, (p.a[1] + p.b[1] + q.a[1] + q.b[1]) / 4]
    const ts = [p.a, p.b, q.a, q.b].map((e) => dot(sub(e, o), p.u))
    const lo = Math.min(...ts)
    const hi = Math.max(...ts)
    out.push({ a: [o[0] + lo * p.u[0], o[1] + lo * p.u[1]], b: [o[0] + hi * p.u[0], o[1] + hi * p.u[1]] })
  }
  return out
}

/** How far past a passage's end (page mm) the walls over it (its portals) may lie. */
const END_REACH_MM = 4
/** Runnable ground enclosed in less than this (square page mm) is a pocket, not where a passage leads. */
const POCKET_MAX_MM2 = 12

/**
 * Path-finding links through underpasses. The walls and out-of-bounds ground on top are drawn
 * across the passage, and its dashed sides may stop short of them: the passage continues
 * through every wall close past each end to the open ground beyond the last one (not a small
 * pocket between walls). With no wall that close, it ends where its sides do.
 */
export function underpassLinks(grid: TerrainGrid, costs: CostGrid, underpasses: readonly Underpass[]): Link[] {
  const { width, height } = costs
  const cellAt = (x: number, y: number) => {
    const cx = Math.floor(x)
    const cy = Math.floor(y)
    return cx < 0 || cy < 0 || cx >= width || cy >= height ? -1 : cy * width + cx
  }
  const open = (i: number) => i >= 0 && Number.isFinite(costs.cost[i]) && !costs.thin[i]
  const pocketMax = POCKET_MAX_MM2 * grid.pxPerMm * grid.pxPerMm
  const pockets = new Map<number, boolean>()
  /** Whether open cell `i` lies in a small enclosed pocket. */
  const inPocket = (i: number) => {
    const known = pockets.get(i)
    if (known !== undefined) return known
    const seen = new Set([i])
    const queue = [i]
    while (queue.length && seen.size < pocketMax) {
      const c = queue.pop()!
      const x = c % width
      for (const n of [x > 0 ? c - 1 : -1, x < width - 1 ? c + 1 : -1, c - width, c + width]) {
        if (n >= 0 && n < width * height && !seen.has(n) && open(n)) {
          seen.add(n)
          queue.push(n)
        }
      }
    }
    const pocket = seen.size < pocketMax
    for (const c of seen) pockets.set(c, pocket)
    return pocket
  }
  const reach = END_REACH_MM * grid.pxPerMm
  const endOf = (p: Coord, dir: Coord) => {
    let walled = false
    let beyond: { i: number; t: number } | null = null
    for (let t = 0; t <= reach; t += 0.5) {
      const i = cellAt(p[0] + dir[0] * t, p[1] + dir[1] * t)
      if (!open(i)) walled = true
      else if (walled && !inPocket(i)) {
        beyond = { i, t }
        walled = false
      }
    }
    if (beyond) return beyond
    const i = cellAt(p[0], p[1])
    return open(i) && !inPocket(i) ? { i, t: 0 } : null
  }
  return underpasses.flatMap((u) => {
    const a = toCell(grid, u.a)
    const b = toCell(grid, u.b)
    const dir = unit(sub(b, a))
    const from = endOf(a, [-dir[0], -dir[1]])
    const to = endOf(b, dir)
    if (!from || !to || from.i === to.i) return []
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) + from.t + to.t
    return [{ from: from.i, to: to.i, cost: length, oneWay: false }]
  })
}
