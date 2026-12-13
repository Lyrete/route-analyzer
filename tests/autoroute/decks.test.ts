import { describe, expect, it } from 'vitest'
import { markDeckSides } from '@/autoroute/decks'
import { createGrid } from '@/autoroute/grid'
import { Terrain } from '@/autoroute/terrain'

describe('markDeckSides', () => {
  /**
   * A deck (columns 9–10, rows 4–15) on a 20×20 paved grid, with wall lines along both sides
   * (columns 8 and 11), a wall line across its end (row 2) and a building (columns 12–15).
   */
  function setup() {
    const g = createGrid([0, 0, 20, 20], 1, Terrain.Paved)
    const at = (x: number, y: number) => y * g.width + x
    const lines = new Uint8Array(g.cells.length)
    g.twoLevel = new Uint8Array(g.cells.length)
    const wallLine = (x: number, y: number) => {
      g.cells[at(x, y)] = Terrain.Impassable
      lines[at(x, y)] = 1
    }
    for (let y = 4; y <= 15; y++) {
      g.twoLevel[at(9, y)] = g.twoLevel[at(10, y)] = 1
      wallLine(8, y)
      wallLine(11, y)
      for (let x = 12; x <= 15; x++) g.cells[at(x, y)] = Terrain.Impassable
    }
    for (let x = 6; x <= 13; x++) wallLine(x, 2)
    markDeckSides(g, lines)
    return { edges: g.deckEdges!, at }
  }

  it('opens the wall lines along the sides', () => {
    const { edges, at } = setup()
    expect(edges[at(8, 9)]).toBe(1)
    expect(edges[at(11, 9)]).toBe(1)
  })

  it('keeps walls past the ends and filled areas such as buildings closed', () => {
    const { edges, at } = setup()
    expect(edges[at(9, 2)]).toBe(0)
    expect(edges[at(12, 9)]).toBe(0)
  })
})
