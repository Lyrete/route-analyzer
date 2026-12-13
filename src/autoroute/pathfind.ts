import { type TerrainGrid } from './grid'
import { Terrain, TERRAIN_COST } from './terrain'

/** Movement costs of one running level. */
export interface Layer {
  /** Cost per cell length; Infinity = impassable. */
  cost: Float32Array
  /** Passable walls and fences: crossing one adds `crossPenalty`. */
  thin: Uint8Array
}

/** Costs of a terrain grid, ready for path finding (built once, used for many legs). */
export interface CostGrid extends Layer {
  width: number
  height: number
  /** Extra cost (cell lengths) for crossing a thin barrier. */
  crossPenalty: number
  /** Cheapest cost per cell length (for the A* heuristic). */
  minCost: number
  /**
   * Two-level structures (bridges, decks). `cost`/`thin` are then the ground level, where the
   * structures' edges don't block; `upper` is the map as drawn, used on the deck and to get on
   * or off it, and `deckOnly` is `upper` limited to the deck.
   */
  twoLevel?: { deck: Uint8Array; upper: Layer; deckOnly: Layer }
}

/** A connection between two cells that ignores what lies between (bridge, tunnel, stairs). */
export interface Link {
  from: number
  to: number
  /** Cost of using it, in cell lengths. */
  cost: number
  oneWay: boolean
}

/** Keeps routes a little away from walls and impassable ground, so it's clear which side they run on. */
export interface WallBuffer {
  /** Width of the buffer in cells. */
  cells: number
  /** Extra cost right next to a wall (fraction of the ground's cost), falling linearly to 0. */
  penalty: number
}

export function costGrid(grid: TerrainGrid, crossPenalty: number, buffer?: WallBuffer): CostGrid {
  const { width, height, cells } = grid
  const cost = new Float32Array(cells.length)
  const thin = new Uint8Array(cells.length)
  let minCost = Infinity
  for (let i = 0; i < cells.length; i++) {
    const c = TERRAIN_COST[cells[i] as Terrain]
    cost[i] = c
    if (c < minCost) minCost = c
    if (cells[i] === Terrain.ThinBarrier) thin[i] = 1
  }
  const result: CostGrid = { width, height, cost, thin, crossPenalty, minCost: Number.isFinite(minCost) ? minCost : 1 }
  const deck = grid.twoLevel
  if (deck) {
    const upper = { cost: cost.slice(), thin: thin.slice() }
    openUnderDecks(result, deck, grid.deckEdges)
    applyBuffer(upper, width, height, buffer)
    const deckOnly = { cost: upper.cost.map((c, i) => (deck[i] ? c : Infinity)), thin: upper.thin }
    result.twoLevel = { deck, upper, deckOnly }
  }
  applyBuffer(result, width, height, buffer)
  return result
}

/** Cells this far (cells) outside a deck may be its edge walls, open at ground level. */
const DECK_EDGE_CELLS = 3

const AROUND: [number, number][] = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
]

/**
 * The ground level of decks. A deck's edges say which way it connects: where it borders the
 * ground with nothing drawn between (its ends), you step on or off at its own level, so there's
 * no room underneath; where an edge line runs along it, the ground continues below and you pass
 * under through the line. Under the deck the ground is what lies beyond those lines: under a
 * bridge across an out-of-bounds road you're still on that road.
 */
function openUnderDecks(g: Layer & { width: number; height: number }, deck: Uint8Array, edges?: Uint8Array) {
  const { width, height, cost, thin } = g
  const n = cost.length
  const r = DECK_EDGE_CELLS
  const neighbours = (i: number, visit: (j: number) => void) => {
    const x = i % width
    const y = (i - x) / width
    for (const [dx, dy] of AROUND) {
      const nx = x + dx
      const ny = y + dy
      if (nx >= 0 && ny >= 0 && nx < width && ny < height) visit(ny * width + nx)
    }
  }
  const nearDeck = (x: number, y: number) => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && deck[ny * width + nx]) return true
      }
    }
    return false
  }
  // 1: the deck's footprint, 2: its edge lines.
  const FOOT = 1
  const EDGE = 2
  const under = new Uint8Array(n)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (edges?.[i] && nearDeck(x, y)) under[i] = EDGE
      else if (deck[i]) under[i] = FOOT
    }
  }
  // An edge line drawn just outside the deck leaves a sliver between them: that's deck too.
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      if (under[i]) continue
      for (const [dx, dy] of AROUND) {
        const back = (y - dy) * width + (x - dx)
        const out = (y + dy) * width + (x + dx)
        if (under[back] === FOOT && under[out] === EDGE) {
          under[i] = FOOT
          break
        }
      }
    }
  }
  // Ground touching the footprint is where you step on or off at deck level (its open ends).
  const top = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if (under[i] !== FOOT) continue
    neighbours(i, (j) => {
      if (!under[j] && !thin[j] && Number.isFinite(cost[j])) top[j] = 1
    })
  }
  // Underneath, there's no headroom next to it.
  const closed = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if (under[i]) neighbours(i, (j) => (closed[i] ||= top[j]))
  }
  // Breadth-first from the ground beyond the edge lines, through the lines (they aren't ground)
  // and the footprint, level by level; where ground of different kinds is equally near, the
  // stricter wins (a sliver of paving between a wall and an out-of-bounds area doesn't open it).
  const through = (i: number) => (under[i] !== 0 && !closed[i]) || thin[i] === 1
  const groundCost = new Float32Array(n).fill(Infinity)
  const level = new Int32Array(n).fill(-1)
  let frontier: number[] = []
  for (let i = 0; i < n; i++) {
    if (!through(i)) continue
    let c = -Infinity
    neighbours(i, (j) => {
      if (!through(j) && !top[j] && !under[j]) c = Math.max(c, cost[j])
    })
    if (c === -Infinity) continue
    groundCost[i] = c
    level[i] = 0
    frontier.push(i)
  }
  for (let d = 1; frontier.length; d++) {
    const next: number[] = []
    for (const i of frontier) {
      neighbours(i, (j) => {
        if (!through(j) || (level[j] !== -1 && level[j] !== d)) return
        if (level[j] === -1) {
          level[j] = d
          groundCost[j] = groundCost[i]
          next.push(j)
        } else groundCost[j] = Math.max(groundCost[j], groundCost[i])
      })
    }
    frontier = next
  }
  for (let i = 0; i < n; i++) {
    if (!under[i]) continue
    cost[i] = closed[i] ? Infinity : groundCost[i]
    thin[i] = 0
  }
}

function applyBuffer(layer: Layer, width: number, height: number, buffer?: WallBuffer) {
  if (!buffer || buffer.cells <= 0 || buffer.penalty <= 0) return
  const { cost, thin } = layer
  const d = wallDistance(cost, thin, width, height, buffer.cells)
  for (let i = 0; i < cost.length; i++) {
    if (d[i] > 0 && d[i] < buffer.cells && Number.isFinite(cost[i])) cost[i] *= 1 + buffer.penalty * (1 - d[i] / buffer.cells)
  }
}

/** Approximate distance (cells) to the nearest impassable or thin-barrier cell, capped at `max`. */
function wallDistance(cost: Float32Array, thin: Uint8Array, width: number, height: number, max: number) {
  const d = new Float32Array(cost.length)
  for (let i = 0; i < d.length; i++) d[i] = !Number.isFinite(cost[i]) || thin[i] ? 0 : max
  const D = Math.SQRT2
  // Two-pass chamfer transform.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      let v = d[i]
      if (v === 0) continue
      if (x > 0) v = Math.min(v, d[i - 1] + 1)
      if (y > 0) {
        v = Math.min(v, d[i - width] + 1)
        if (x > 0) v = Math.min(v, d[i - width - 1] + D)
        if (x < width - 1) v = Math.min(v, d[i - width + 1] + D)
      }
      d[i] = v
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x
      let v = d[i]
      if (v === 0) continue
      if (x < width - 1) v = Math.min(v, d[i + 1] + 1)
      if (y < height - 1) {
        v = Math.min(v, d[i + width] + 1)
        if (x < width - 1) v = Math.min(v, d[i + width + 1] + D)
        if (x > 0) v = Math.min(v, d[i + width - 1] + D)
      }
      d[i] = v
    }
  }
  return d
}

/**
 * 16 neighbours: 8 around plus knight moves (headings every ~22.5°), so straight lines in most
 * directions cost close to their true length. `via` are the cells a move passes through.
 */
interface Move {
  dx: number
  dy: number
  len: number
  via: [number, number][]
}

const MOVES = (() => {
  const out: Move[] = []
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      const ax = Math.abs(dx)
      const ay = Math.abs(dy)
      if ((ax === 0 && ay === 0) || ax + ay > 3 || (ax === 2 && ay === 0) || (ax === 0 && ay === 2) || (ax === 2 && ay === 2)) continue
      const via: [number, number][] = []
      // Diagonals may not cut between two cells touching at a corner; knight moves cross two cells.
      if (ax === 1 && ay === 1) via.push([dx, 0], [0, dy])
      else if (ax === 1 && ay === 2) via.push([0, Math.sign(dy)], [dx, Math.sign(dy)])
      else if (ax === 2 && ay === 1) via.push([Math.sign(dx), 0], [Math.sign(dx), dy])
      out.push({ dx, dy, len: Math.hypot(dx, dy), via })
    }
  }
  return out
})()

class Heap {
  private keys: number[] = []
  private items: number[] = []
  get size() {
    return this.items.length
  }
  push(key: number, item: number) {
    const { keys, items } = this
    let i = items.length
    keys.push(key)
    items.push(item)
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (keys[parent] <= key) break
      keys[i] = keys[parent]
      items[i] = items[parent]
      i = parent
    }
    keys[i] = key
    items[i] = item
  }
  pop(): number {
    const { keys, items } = this
    const top = items[0]
    const lastKey = keys.pop()!
    const lastItem = items.pop()!
    if (items.length) {
      let i = 0
      const n = items.length
      for (;;) {
        let child = 2 * i + 1
        if (child >= n) break
        if (child + 1 < n && keys[child + 1] < keys[child]) child++
        if (keys[child] >= lastKey) break
        keys[i] = keys[child]
        items[i] = items[child]
        i = child
      }
      keys[i] = lastKey
      items[i] = lastItem
    }
    return top
  }
}

/**
 * Nearest cell to (x, y) that is passable and not a barrier, within `radius` cells. With
 * `minReach`, cells from which fewer passable cells can be reached are skipped: a control
 * centre between point symbols or wall stubs mustn't land in a pocket that leads nowhere.
 */
export function snap(g: CostGrid, x: number, y: number, radius: number, minReach = 1): number | null {
  const candidates: { i: number; d: number }[] = []
  const r = Math.ceil(radius)
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const cx = Math.floor(x) + dx
      const cy = Math.floor(y) + dy
      if (cx < 0 || cy < 0 || cx >= g.width || cy >= g.height) continue
      const i = cy * g.width + cx
      if (!Number.isFinite(g.cost[i]) || g.thin[i]) continue
      const d = Math.hypot(cx + 0.5 - x, cy + 0.5 - y)
      if (d <= radius) candidates.push({ i, d })
    }
  }
  candidates.sort((a, b) => a.d - b.d)
  const pocket = new Set<number>()
  for (const { i } of candidates) {
    if (pocket.has(i)) continue
    const reached = reach(g, i, minReach)
    if (reached.size >= minReach) return i
    for (const c of reached) pocket.add(c)
  }
  return null
}

/** Passable cells reachable from `start` (4-connected, across thin barriers), up to `limit`. */
function reach(g: CostGrid, start: number, limit: number): Set<number> {
  const seen = new Set([start])
  const queue = [start]
  while (queue.length && seen.size < limit) {
    const c = queue.pop()!
    const x = c % g.width
    for (const n of [x > 0 ? c - 1 : -1, x < g.width - 1 ? c + 1 : -1, c - g.width, c + g.width]) {
      if (n >= 0 && n < g.cost.length && !seen.has(n) && Number.isFinite(g.cost[n])) {
        seen.add(n)
        queue.push(n)
      }
    }
  }
  return seen
}

export interface PathResult {
  /** Cells from start to goal. */
  cells: number[]
  /** Running level at each cell: 0 ground, 1 on a deck. */
  levels: number[]
  /** Cost so far at each cell (cell lengths). */
  costs: number[]
  /** Indices into `cells` where a link starts (the next cell is its end). */
  linkStarts: number[]
}

/** Cost of one move on a layer, or Infinity if it is blocked. */
function moveCost(layer: Layer, width: number, crossPenalty: number, i: number, x: number, y: number, m: Move, j: number) {
  const { cost, thin } = layer
  if (!Number.isFinite(cost[j]) || !Number.isFinite(cost[i])) return Infinity
  let sum = cost[i] + cost[j]
  let crosses = thin[j] === 1
  for (const [vx, vy] of m.via) {
    const v = (y + vy) * width + (x + vx)
    if (!Number.isFinite(cost[v])) return Infinity
    sum += cost[v]
    if (thin[v]) crosses = true
  }
  return (m.len * sum) / (2 + m.via.length) + (crosses && !thin[i] ? crossPenalty : 0)
}

/**
 * Cheapest path from `start` to `goal` (A*), or null if there is none. With two-level
 * structures the search runs on both levels: you get on or off a deck only where the map as
 * drawn lets you step between the deck and the ground next to it.
 */
export function findPath(g: CostGrid, start: number, goal: number, links: readonly Link[] = []): PathResult | null {
  const { width, height, crossPenalty, minCost, twoLevel } = g
  const n = g.cost.length
  const states = twoLevel ? 2 * n : n
  const best = new Float64Array(states).fill(Infinity)
  const from = new Int32Array(states).fill(-1)
  const viaLink = new Uint8Array(states)
  const closed = new Uint8Array(states)
  const gx = goal % width
  const gy = (goal - gx) / width
  const h = (i: number) => {
    const x = i % width
    return Math.hypot(x - gx, (i - x) / width - gy) * minCost
  }
  const linksFrom = new Map<number, { to: number; cost: number }[]>()
  const addLink = (a: number, b: number, c: number) => {
    const list = linksFrom.get(a) ?? []
    list.push({ to: b, cost: c })
    linksFrom.set(a, list)
  }
  for (const l of links) {
    addLink(l.from, l.to, l.cost)
    if (!l.oneWay) addLink(l.to, l.from, l.cost)
  }

  const heap = new Heap()
  best[start] = 0
  heap.push(h(start), start)
  if (twoLevel?.deck[start]) {
    best[start + n] = 0
    heap.push(h(start), start + n)
  }
  let reached = -1
  while (heap.size) {
    const s = heap.pop()
    if (closed[s]) continue
    closed[s] = 1
    const i = s % n
    if (i === goal) {
      reached = s
      break
    }
    const onDeck = s >= n
    const x = i % width
    const y = (i - x) / width
    const gs = best[s]
    const relax = (t: number, c: number, link: boolean) => {
      const next = gs + c
      if (next < best[t]) {
        best[t] = next
        from[t] = s
        viaLink[t] = link ? 1 : 0
        heap.push(next + h(t % n), t)
      }
    }
    for (const m of MOVES) {
      const nx = x + m.dx
      const ny = y + m.dy
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const j = ny * width + nx
      if (onDeck) {
        // On the deck: the map as drawn; stepping off it lands on the ground.
        const t = twoLevel!.deck[j] ? j + n : j
        if (!closed[t]) relax(t, moveCost(twoLevel!.upper, width, crossPenalty, i, x, y, m, j), false)
        continue
      }
      if (!closed[j]) relax(j, moveCost(g, width, crossPenalty, i, x, y, m, j), false)
      // Getting on a deck from the ground beside it.
      if (twoLevel && !twoLevel.deck[i] && twoLevel.deck[j] && !closed[j + n]) {
        relax(j + n, moveCost(twoLevel.upper, width, crossPenalty, i, x, y, m, j), false)
      }
    }
    if (!onDeck) for (const l of linksFrom.get(i) ?? []) if (!closed[l.to]) relax(l.to, l.cost, true)
  }
  if (reached < 0) return null

  const statesOnPath: number[] = []
  for (let s = reached; s !== -1; s = from[s]) statesOnPath.push(s)
  statesOnPath.reverse()
  const linkStarts: number[] = []
  statesOnPath.forEach((s, k) => {
    if (k > 0 && viaLink[s]) linkStarts.push(k - 1)
  })
  return {
    cells: statesOnPath.map((s) => s % n),
    levels: statesOnPath.map((s) => (s >= n ? 1 : 0)),
    costs: statesOnPath.map((s) => best[s]),
    linkStarts,
  }
}

/** Cost of the straight segment between two cells (cell lengths), or Infinity if it is blocked. */
export function segmentCost(g: CostGrid, a: number, b: number, layer: Layer = g): number {
  const { width, crossPenalty } = g
  const { cost, thin } = layer
  const ax = (a % width) + 0.5
  const ay = Math.floor(a / width) + 0.5
  const bx = (b % width) + 0.5
  const by = Math.floor(b / width) + 0.5
  const len = Math.hypot(bx - ax, by - ay)
  const steps = Math.max(1, Math.ceil(len * 2))
  const ds = len / steps
  let total = 0
  let prev = a
  let prevThin = thin[a] === 1
  for (let s = 1; s <= steps; s++) {
    const t = s / steps
    const x = Math.floor(ax + (bx - ax) * t)
    const y = Math.floor(ay + (by - ay) * t)
    const i = y * width + x
    // Moving diagonally between samples must not slip between corner-touching blocked cells.
    if (i !== prev) {
      const px = prev % width
      const py = Math.floor(prev / width)
      if (x !== px && y !== py && !Number.isFinite(cost[py * width + x]) && !Number.isFinite(cost[y * width + px])) return Infinity
    }
    const c = cost[i]
    if (!Number.isFinite(c)) return Infinity
    total += c * ds
    const isThin = thin[i] === 1
    if (isThin && !prevThin) total += crossPenalty
    prevThin = isThin
    prev = i
  }
  return total
}

/** Allowed extra cost of a straightened segment over the grid path it replaces. */
const SMOOTH_TOLERANCE = 1.01
/** Give up looking further ahead after this many segments in a row fail. */
const SMOOTH_PATIENCE = 40

/**
 * Straightens a grid path: from each kept point, jump to the furthest later point whose
 * straight segment costs no more than the path between them. Links and steps on or off a deck
 * stay as they are.
 */
export function smoothPath(g: CostGrid, path: PathResult): number[] {
  const { cells, costs, levels, linkStarts } = path
  const fixed = new Set(linkStarts)
  for (let k = 0; k + 1 < cells.length; k++) if (levels[k] !== levels[k + 1]) fixed.add(k)
  const out: number[] = [cells[0]]
  let i = 0
  while (i < cells.length - 1) {
    if (fixed.has(i)) {
      out.push(cells[i + 1])
      i++
      continue
    }
    // Smooth up to the next fixed step, on this piece's level.
    let end = i + 1
    while (end < cells.length - 1 && !fixed.has(end)) end++
    const layer = levels[i] === 1 && g.twoLevel ? g.twoLevel.deckOnly : g
    let bestJ = i + 1
    let fails = 0
    for (let j = i + 2; j <= end && fails < SMOOTH_PATIENCE; j++) {
      const c = segmentCost(g, cells[i], cells[j], layer)
      if (c <= (costs[j] - costs[i]) * SMOOTH_TOLERANCE + 1e-9) {
        bestJ = j
        fails = 0
      } else fails++
    }
    out.push(cells[bestJ])
    i = bestJ
  }
  return out
}
