import { MapScale } from '@/geo/scale'
import type { GameCourse, GameMap } from '../legs'

/**
 * Tiistaikorttelit 8.12. Control positions were read from the PDF's overprint. Route choices
 * live next to the map in `public/game-maps/` (drawn in the dev-only admin, not committed).
 */
const map = (page: number): GameMap => ({ file: 'tiistaikorttelit.pdf', page, scale: MapScale.Park, standard: 'issprom-2019' })

// Start triangle and finish circle sit at the same spot.
const START = [195.51, 39.43]
const FINISH = [195.21, 39.47]

export const courseA: GameCourse = {
  id: 'tiistaikorttelit-a',
  name: 'Tiistaikorttelit A',
  map: map(1),
  controls: [
    START,
    [198.11, 72.66],
    [190.96, 81.01],
    [163.01, 77.1],
    [146.48, 111.09],
    [134.79, 131.06],
    [160.91, 150.96],
    [126.23, 156.16],
    [112.36, 171.05],
    [96.11, 176.83],
    [114.77, 188.66],
    [126.23, 156.16],
    [187.21, 103.38],
    [137.67, 99],
    [118.82, 72.09],
    [110.77, 65.52],
    [144.41, 74.01],
    [150.28, 67.7],
    FINISH,
  ],
}

export const courseB: GameCourse = {
  id: 'tiistaikorttelit-b',
  name: 'Tiistaikorttelit B',
  map: map(2),
  controls: [
    START,
    [198.11, 72.66],
    [190.96, 81.01],
    [163.01, 77.1],
    [134.79, 131.06],
    [160.91, 150.96],
    [126.23, 156.16],
    [112.81, 156.83],
    [102.67, 154.44],
    [109.21, 144.65],
    [137.67, 99],
    [118.82, 72.09],
    [144.43, 73.93],
    [150.28, 67.7],
    FINISH,
  ],
}
