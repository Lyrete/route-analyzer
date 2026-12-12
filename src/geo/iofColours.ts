/**
 * Orienteering map colours in CMYK percentages, from "IOF Map Specifications – Printing and
 * Colour Definitions", Revision 4, September 2024 (chapter 6, colour order table). The screen
 * colours are generated from these with pdf.js (`bun run gen:palette`).
 */
export const IOF_CMYK = {
  white: [0, 0, 0, 0],
  black: [0, 0, 0, 100],
  black50: [0, 0, 0, 50],
  black35: [0, 0, 0, 35],
  black20: [0, 0, 0, 20],
  brown: [25, 75, 100, 0],
  brown50: [10, 35, 50, 0],
  brown30: [6, 23, 33, 0],
  // Values before the September 2024 revision; older maps still use them.
  brownBefore2024: [0, 56, 100, 18],
  brown50Before2024: [0, 28, 50, 9],
  brown30Before2024: [0, 17, 30, 5],
  blue: [100, 0, 0, 0],
  blue70: [70, 0, 0, 0],
  blue50: [50, 0, 0, 0],
  blue30: [30, 0, 0, 0],
  yellow: [0, 27, 79, 0],
  yellow75: [0, 20, 59, 0],
  yellow50: [0, 14, 40, 0],
  green: [80, 0, 100, 0],
  green60: [48, 0, 60, 0],
  green30: [24, 0, 30, 0],
  darkGreen: [100, 0, 80, 30],
  olive: [38, 27, 100, 0],
  purple: [35, 85, 0, 0],
  purple50: [18, 43, 0, 0],
} as const satisfies Record<string, readonly [number, number, number, number]>

export type IofColourId = keyof typeof IOF_CMYK
