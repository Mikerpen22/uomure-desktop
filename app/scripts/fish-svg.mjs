// Writes uomure's fish, the Chief of the cast, from uomure's avatar engine: assets/fish.svg at the
// regular stroke weight and assets/fish-small.svg at the heavier weight the engine uses at 32 px
// and below. The engine is not part of this repository, so its folder is an argument.
// Usage: node scripts/fish-svg.mjs <avatars folder holding sketch.mjs>, then npm run icon and
// node scripts/start-assets.mjs to redraw the icons and the start page from the new fish.
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [folder] = process.argv.slice(2)
if (!folder) {
  console.error('fish-svg: usage: node scripts/fish-svg.mjs <avatars folder holding sketch.mjs>')
  process.exit(2)
}
const { svg, seedOf } = await import(pathToFileURL(join(resolve(folder), 'sketch.mjs')).href)
const assets = new URL('../assets/', import.meta.url)
const fish = size => `${svg({ creature: 'uo', seed: seedOf('chief'), size, eyes: 'idle' })}\n`
writeFileSync(new URL('fish.svg', assets), fish(96))
writeFileSync(new URL('fish-small.svg', assets), fish(32))
console.log('fish-svg: wrote assets/fish.svg and assets/fish-small.svg')
