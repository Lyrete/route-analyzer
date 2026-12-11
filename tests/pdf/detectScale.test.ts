import { describe, expect, it } from 'vitest'
import { detectScale } from '@/pdf/detectScale'
import { MapScale } from '@/geo/scale'

const scales = (text: string, fileName?: string) => detectScale(text, fileName).map((c) => c.scale)

describe('detectScale', () => {
  it('finds common notations', () => {
    expect(scales('Scale 1:4000')).toEqual([MapScale.Sprint])
    expect(scales('Mittakaava 1 : 4 000')).toEqual([MapScale.Sprint])
    expect(scales('1:4.000')).toEqual([MapScale.Sprint])
    expect(scales('1:4,000')).toEqual([MapScale.Sprint])
    expect(scales('1:15 000')).toEqual([MapScale.Forest])
    expect(scales('M 1:4 000')).toEqual([MapScale.Sprint])
    expect(scales('1∶3000')).toEqual([MapScale.SprintLarge])
  })

  it('matches across split text items', () => {
    expect(scales('1: 4000 Ekvidistans 2 m')).toEqual([MapScale.Sprint])
  })

  it('ignores things that are not map scales', () => {
    expect(scales('11:4000')).toEqual([])
    expect(scales('Start 1:30 pm, 12:45')).toEqual([])
    expect(scales('Updated 1/2026')).toEqual([])
    expect(scales('Ratio 1:2')).toEqual([])
    expect(scales('1:1000000')).toEqual([])
  })

  it('does not swallow following numbers', () => {
    expect(scales('1:4000 2026')).toEqual([MapScale.Sprint])
  })

  it('ranks by frequency, then common scales', () => {
    expect(scales('1:3000 1:4000 1:4000')).toEqual([MapScale.Sprint, MapScale.SprintLarge])
    expect(scales('1:4100 1:4000')).toEqual([MapScale.Sprint, 4100])
  })

  it('falls back to the file name', () => {
    const [c] = detectScale('', 'Sprint_Final_A4_1-4000_print.pdf')
    expect(c).toMatchObject({ scale: MapScale.Sprint, source: 'filename' })
    expect(scales('', 'map 1_3000.pdf')).toEqual([MapScale.SprintLarge])
    expect(scales('', 'sprint2026.pdf')).toEqual([])
  })

  it('prefers page text over the file name', () => {
    expect(scales('1:4000', 'map_1-3000.pdf')).toEqual([MapScale.Sprint, MapScale.SprintLarge])
    expect(detectScale('1:4000', 'map_1-4000.pdf')).toHaveLength(1)
  })
})
