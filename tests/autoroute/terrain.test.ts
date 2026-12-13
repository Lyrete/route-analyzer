import { describe, expect, it } from 'vitest'
import { calibrate, isStricter, Terrain } from '@/autoroute/terrain'

describe('isStricter', () => {
  it('lets anything drawn on unpainted paper replace it, walls included', () => {
    expect(isStricter(Terrain.Impassable, Terrain.Outside)).toBe(true)
    expect(isStricter(Terrain.ThinBarrier, Terrain.Outside)).toBe(true)
    expect(isStricter(Terrain.Outside, Terrain.Paved)).toBe(false)
  })

  it('ranks barriers above any ground', () => {
    expect(isStricter(Terrain.ThinBarrier, Terrain.Fight)).toBe(true)
    expect(isStricter(Terrain.Impassable, Terrain.ThinBarrier)).toBe(true)
  })
})

describe('calibrate', () => {
  it('gives a colour its next nearest palette colour when a closer, more used one took its nearest', () => {
    const match = calibrate([
      { rgb: [0x42, 0xba, 0x53], weight: 100 },
      { rgb: [0x34, 0x92, 0x40], weight: 10 },
    ])
    expect(match(0x42, 0xba, 0x53).id).toBe('green')
    expect(match(0x34, 0x92, 0x40).id).toBe('darkGreen')
  })
})
