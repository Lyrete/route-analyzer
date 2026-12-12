/**
 * Writes `src/geo/iofPalette.generated.json`: the IOF map colours as pdf.js renders them.
 * Run with `bun run gen:palette` after changing `src/geo/iofColours.ts` or upgrading pdf.js
 * (a test fails when the file is out of date).
 */
import { writeFileSync } from 'node:fs'
import { generateIofPalette } from './iofPalette.ts'

const OUT = new URL('../src/geo/iofPalette.generated.json', import.meta.url)

const palette = await generateIofPalette()
const lines = Object.entries(palette).map(([id, rgb]) => `  "${id}": [${rgb.join(', ')}]`)
writeFileSync(OUT, `{\n${lines.join(',\n')}\n}\n`)
console.log(`Wrote ${lines.length} colours to ${OUT.pathname}`)
