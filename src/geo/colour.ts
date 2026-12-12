import { converter, differenceCiede2000, type Lab65, modeLab65, modeRgb, useMode as registerMode } from 'culori/fn'

// culori/fn only includes the colour spaces that are registered (keeps the bundle small).
// (Renamed: `useMode` is not a React hook.)
registerMode(modeRgb)
registerMode(modeLab65)

const toLab = converter('lab65')
const ciede2000 = differenceCiede2000()

/** An sRGB colour (0–255 channels) in CIELAB, ready for `colourDistance`. */
export function labOf(r: number, g: number, b: number): Lab65 {
  const lab = toLab({ mode: 'rgb', r: r / 255, g: g / 255, b: b / 255 })
  if (!lab) throw new Error(`Cannot convert rgb(${r}, ${g}, ${b})`)
  return lab
}

/** Perceptual colour difference (CIEDE2000): about 1 is just noticeable. */
export function colourDistance(a: Lab65, b: Lab65): number {
  return ciede2000(a, b)
}
