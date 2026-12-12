/**
 * Orienteering map standards: symbol sizes, enlargement rules and colours.
 *
 * Sizes are from the IOF specifications in `guidelines/` (ISOM 2017-2 and ISSprOM 2019-2,
 * Revision 6, January 2024); colours from "IOF Map Specifications – Printing and Colour
 * Definitions", Revision 4, September 2024 (chapter 6, colour order table).
 */

import type { IofColourId } from './iofColours'
import IOF_RGB from './iofPalette.generated.json'

export type MapStandardId = 'issprom-2019' | 'isom-2017'

/** What a palette colour is used for (contour recognition and standard recognition). */
export type ColourGroup =
  | 'contour'
  | 'paved30'
  | 'paved50'
  | 'buildingGrey'
  | 'canopy'
  | 'green'
  | 'darkGreen'
  | 'yellow'
  | 'yellow75'
  | 'blue30'
  | 'purple50'
  | 'olive'
  | 'white'
  | 'black'
  | 'blue'
  | 'purple'

export interface PaletteColor {
  name: string
  rgb: [number, number, number]
  group: ColourGroup
}

export interface OverprintSpec {
  /** Control circle diameter (symbol 703). */
  controlDiameter: number
  /** Line width of circles, triangle and leg lines. */
  lineWidth: number
  /** Start triangle side (701). */
  startSide: number
  /** Finish: two concentric circles (706). */
  finishInnerDiameter: number
  finishOuterDiameter: number
  /** Control number height (704). */
  numberHeight: number
}

export interface MapStandard {
  id: MapStandardId
  name: string
  /** Scale the symbol sizes are given for. */
  baseScale: number
  /** Print mm at the base scale. */
  overprint: OverprintSpec
  /** Contour (101) and index contour (102) line widths, print mm at the base scale. */
  contour: { width: number; indexWidth: number }
  /** Earth bank (104) tag spacing, centre to centre, print mm at the base scale. */
  earthBankTagSpacing: number
  /** Small knoll (109) diameter, print mm at the base scale. */
  knollDiameter: number
  /** Usual contour interval (m) when the map doesn't say. */
  defaultInterval: number
  palette: PaletteColor[]
}

/**
 * Both specifications: "When a map is enlarged, all lines, symbols and screens shall be
 * enlarged proportionally" (ISOM 1:10 000 = 150 %; ISSprOM 1:3000). Symbols are then a fixed
 * size on the ground, so at `scale` they are this many times their base print size.
 */
export function symbolEnlargement(standard: MapStandard, scale: number): number {
  return standard.baseScale / scale
}

/** `fg` covering `coverage` of a pixel over `bg` (anti-aliased line edges). */
function blend(fg: Rgb, bg: Rgb, coverage: number): Rgb {
  return [0, 1, 2].map((i) => Math.round(fg[i] * coverage + bg[i] * (1 - coverage))) as Rgb
}

type Rgb = [number, number, number]

/** An IOF colour as pdf.js renders it (generated from `IOF_CMYK`, see `iofColours.ts`). */
const rgbOf = (id: IofColourId): Rgb => IOF_RGB[id] as Rgb

const colour = (name: string, group: ColourGroup, id: IofColourId): PaletteColor => ({ name, group, rgb: rgbOf(id) })

/** Brown line edges: a thin line mostly covering a pixel over the usual backgrounds. */
function brownLine(id: IofColourId, label: string): PaletteColor[] {
  const brown = rgbOf(id)
  return [
    { name: label, rgb: brown, group: 'contour' },
    ...(['white', 'yellow', 'green'] as const).map((bg) => ({
      name: `${label} over ${bg}`,
      rgb: blend(brown, rgbOf(bg), 0.75),
      group: 'contour' as const,
    })),
  ]
}

/** Colours both standards use. */
const COMMON: PaletteColor[] = [
  // Brown changed in September 2024; maps made before then use the old values.
  ...brownLine('brown', 'Brown 100 %'),
  ...brownLine('brownBefore2024', 'Brown 100 % (before 2024)'),
  colour('Brown 50 % for paved area', 'paved50', 'brown50'),
  colour('Brown 50 % for paved area (before 2024)', 'paved50', 'brown50Before2024'),
  colour('White', 'white', 'white'),
  colour('Black 100 %', 'black', 'black'),
  // Maps exported as RGB use pure black, far from how pdf.js renders CMYK black.
  { name: 'Black 100 % (RGB export)', rgb: [0, 0, 0], group: 'black' },
  colour('Black 50 % for large buildings', 'buildingGrey', 'black50'),
  colour('Black 35 % area symbols', 'canopy', 'black35'),
  colour('Black 20 % for canopy', 'canopy', 'black20'),
  colour('Blue 100 %', 'blue', 'blue'),
  colour('Blue 70 % area symbols', 'blue', 'blue70'),
  colour('Blue 50 % area symbols', 'blue', 'blue50'),
  colour('Yellow 100 % area symbols', 'yellow', 'yellow'),
  colour('Yellow 50 % area symbols', 'yellow', 'yellow50'),
  colour('Green 100 % area symbols', 'green', 'green'),
  colour('Green 60 % area symbols', 'green', 'green60'),
  colour('Green 30 % area symbols', 'green', 'green30'),
  colour('Olive green', 'olive', 'olive'),
  colour('Purple for course overprint', 'purple', 'purple'),
]

/** Only ISSprOM 2019-2 uses these. */
const SPRINT_ONLY: PaletteColor[] = [
  colour('Brown 30 % for paved area', 'paved30', 'brown30'),
  colour('Brown 30 % for paved area (before 2024)', 'paved30', 'brown30Before2024'),
  colour('Blue 30 % area symbols', 'blue30', 'blue30'),
  colour('Purple 50 % area symbol', 'purple50', 'purple50'),
  colour('Dark green area symbols', 'darkGreen', 'darkGreen'),
]

/** Only ISOM 2017-2 uses these (its dark green is for forest edge lines only). */
const FOREST_ONLY: PaletteColor[] = [
  colour('Yellow 75 % area symbols', 'yellow75', 'yellow75'),
  colour('Dark green for forest edges', 'darkGreen', 'darkGreen'),
]

export const MAP_STANDARDS: Record<MapStandardId, MapStandard> = {
  'issprom-2019': {
    id: 'issprom-2019',
    name: 'ISSprOM 2019',
    baseScale: 4000,
    overprint: {
      controlDiameter: 6.0,
      lineWidth: 0.35,
      startSide: 7.0,
      finishInnerDiameter: 5.0,
      finishOuterDiameter: 7.0,
      numberHeight: 4.0,
    },
    contour: { width: 0.21, indexWidth: 0.3 },
    earthBankTagSpacing: 0.75,
    knollDiameter: 0.75,
    // "Normally either 2 m or 2.5 m."
    defaultInterval: 2.5,
    palette: [...COMMON, ...SPRINT_ONLY],
  },
  'isom-2017': {
    id: 'isom-2017',
    name: 'ISOM 2017-2',
    baseScale: 15000,
    overprint: {
      controlDiameter: 5.0,
      lineWidth: 0.35,
      startSide: 6.0,
      finishInnerDiameter: 4.0,
      finishOuterDiameter: 6.0,
      numberHeight: 4.0,
    },
    contour: { width: 0.14, indexWidth: 0.25 },
    earthBankTagSpacing: 0.5,
    knollDiameter: 0.5,
    // "The contour interval for orienteering maps is 5 m" (2.5 m in flat terrain).
    defaultInterval: 5,
    palette: [...COMMON, ...FOREST_ONLY],
  },
}

export const MAP_STANDARD_IDS = Object.keys(MAP_STANDARDS) as MapStandardId[]

export type StandardSource = 'text' | 'colours' | 'scale' | 'user'

/** Share (0–1) of a page's pixels in each colour group; `other` = far from every palette colour. */
export type ColourShares = Partial<Record<ColourGroup | 'other', number>>

export interface StandardGuess {
  id: MapStandardId
  source: StandardSource
  /** Why, for the UI (colour recognition only). */
  evidence?: string
}

/** Tuning for recognising the standard from colour shares (fractions of the coloured area). */
const COLOURS = {
  /** Below this much colour (non-white) on the page, there is nothing to judge. */
  minColoured: 0.05,
  /**
   * Colours only one standard uses: brown 30 % paving and blue 30 % (ISSprOM), yellow 75 %
   * (ISOM). Some show up anyway at the anti-aliased edges of neighbouring tints, so they
   * need a real share, and the other standard's colours must be nearly absent.
   */
  sprintOnly: 0.03,
  forestOnly: 0.05,
  otherStandardMax: 0.015,
  /** Paved areas and grey buildings above this (and more than greens): sprint. */
  sprintUrban: 0.12,
  /** Greens above this with hardly any paved areas or buildings: forest. */
  forestGreen: 0.3,
  forestMaxUrban: 0.05,
}

/**
 * Recognises the standard from the share of each colour group on the page: first from
 * colours only one standard uses, then from the mix (sprint maps are dominated by paved
 * areas and grey buildings, forest maps by vegetation greens). Null when unclear, e.g. a park.
 */
export function standardFromColours(shares: ColourShares): StandardGuess | null {
  const s = (g: ColourGroup | 'other') => shares[g] ?? 0
  const coloured = 1 - s('white') - s('other')
  if (coloured < COLOURS.minColoured) return null
  const share = (...groups: ColourGroup[]) => groups.reduce((sum, g) => sum + s(g), 0) / coloured

  const sprintOnly = share('paved30', 'blue30')
  const forestOnly = share('yellow75')
  if (sprintOnly >= COLOURS.sprintOnly && forestOnly <= COLOURS.otherStandardMax) {
    return { id: 'issprom-2019', source: 'colours', evidence: 'brown 30 % paving or blue 30 %, used only on sprint maps' }
  }
  if (forestOnly >= COLOURS.forestOnly && sprintOnly <= COLOURS.otherStandardMax) {
    return { id: 'isom-2017', source: 'colours', evidence: 'yellow 75 %, used only on forest maps' }
  }

  const urban = share('paved30', 'paved50', 'buildingGrey')
  const green = share('green')
  if (urban > green && urban >= COLOURS.sprintUrban) {
    return { id: 'issprom-2019', source: 'colours', evidence: 'paved areas and buildings' }
  }
  if (green >= COLOURS.forestGreen && urban <= COLOURS.forestMaxUrban) {
    return { id: 'isom-2017', source: 'colours', evidence: 'mostly vegetation greens' }
  }
  return null
}

/**
 * The standard a page follows: named in its text, else recognised from its colours, else
 * from the scale (1:5 000 and larger maps → ISSprOM, otherwise ISOM).
 */
export function guessStandard(pageText: string, originalScale: number, shares?: ColourShares | null): StandardGuess {
  if (/\bISSprOM\b/i.test(pageText)) return { id: 'issprom-2019', source: 'text' }
  if (/\bISOM\b/i.test(pageText)) return { id: 'isom-2017', source: 'text' }
  const fromColours = shares ? standardFromColours(shares) : null
  if (fromColours) return fromColours
  return { id: originalScale <= 5000 ? 'issprom-2019' : 'isom-2017', source: 'scale' }
}

/** Every palette colour of every standard (for recognising which one a map uses). */
export const ALL_COLOURS: PaletteColor[] = [
  ...new Map(Object.values(MAP_STANDARDS).flatMap((s) => s.palette.map((p) => [p.name, p] as const))).values(),
]
