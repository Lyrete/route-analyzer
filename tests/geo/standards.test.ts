import { describe, expect, it } from 'vitest'
import { MapScale } from '@/geo/scale'
import { guessStandard, MAP_STANDARDS, standardFromColours, symbolEnlargement } from '@/geo/standards'

describe('guessStandard', () => {
  it('uses a standard named in the map text', () => {
    expect(guessStandard('Drawn to ISSprOM 2019-2', MapScale.Forest)).toEqual({ id: 'issprom-2019', source: 'text' })
    expect(guessStandard('ISOM 2017-2, equidistance 5 m', MapScale.Sprint)).toEqual({ id: 'isom-2017', source: 'text' })
  })

  it('falls back to the scale', () => {
    expect(guessStandard('', MapScale.Sprint)).toEqual({ id: 'issprom-2019', source: 'scale' })
    expect(guessStandard('', MapScale.Park)).toEqual({ id: 'issprom-2019', source: 'scale' })
    expect(guessStandard('', MapScale.Middle)).toEqual({ id: 'isom-2017', source: 'scale' })
  })

  it('does not mistake words containing the names', () => {
    expect(guessStandard('Isometric view', MapScale.Sprint).source).toBe('scale')
  })
})

describe('symbolEnlargement', () => {
  it('enlarges symbols proportionally with the map', () => {
    const isom = MAP_STANDARDS['isom-2017']
    expect(symbolEnlargement(isom, MapScale.Forest)).toBe(1)
    expect(symbolEnlargement(isom, MapScale.Middle)).toBe(1.5)
    expect(symbolEnlargement(MAP_STANDARDS['issprom-2019'], MapScale.SprintLarge)).toBeCloseTo(4 / 3)
  })
})

describe('standardFromColours', () => {
  it('recognises a sprint map from paved areas and buildings', () => {
    expect(standardFromColours({ white: 0.3, paved30: 0.25, buildingGrey: 0.15, green: 0.1, contour: 0.05 })).toMatchObject({
      id: 'issprom-2019',
      source: 'colours',
    })
  })

  it('recognises a forest map from yellow 75 %, which only ISOM uses', () => {
    expect(standardFromColours({ white: 0.5, yellow75: 0.05, green: 0.05, paved50: 0.1, buildingGrey: 0.1 })).toMatchObject({
      id: 'isom-2017',
      evidence: expect.stringContaining('yellow 75'),
    })
  })

  it('ignores exclusive colours when both kinds show up', () => {
    // Forest greens win via the mix; the stray sprint-only tint doesn't decide.
    expect(standardFromColours({ white: 0.3, green: 0.4, yellow75: 0.05, paved30: 0.02 })?.id).toBe('isom-2017')
  })

  it('recognises a sprint map from a little brown 30 % paving', () => {
    expect(standardFromColours({ white: 0.6, paved30: 0.03, yellow: 0.2, green: 0.02 })?.id).toBe('issprom-2019')
  })

  it('recognises a forest map from greens with hardly any paving', () => {
    expect(standardFromColours({ white: 0.4, green: 0.35, yellow: 0.1, contour: 0.1, black: 0.04 })).toMatchObject({
      id: 'isom-2017',
      source: 'colours',
    })
  })

  it('stays undecided for a mixed park map or an almost empty page', () => {
    expect(standardFromColours({ white: 0.3, green: 0.3, paved50: 0.08, yellow: 0.25, buildingGrey: 0.02 })).toBeNull()
    expect(standardFromColours({ white: 0.97, other: 0.01 })).toBeNull()
  })
})

describe('guessStandard precedence', () => {
  const forestColours = { white: 0.4, green: 0.4, contour: 0.1 }

  it('prefers the text, then the colours, then the scale', () => {
    expect(guessStandard('ISSprOM 2019', MapScale.Forest, forestColours).source).toBe('text')
    expect(guessStandard('', MapScale.Sprint, forestColours)).toMatchObject({ id: 'isom-2017', source: 'colours' })
    expect(guessStandard('', MapScale.Sprint, { white: 0.99 })).toEqual({ id: 'issprom-2019', source: 'scale' })
  })
})
