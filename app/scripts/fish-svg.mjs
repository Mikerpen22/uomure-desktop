// Writes uomure's ink + wash cast from uomure's avatar engine: assets/fish.svg at the regular
// stroke weight and assets/fish-small.svg at the heavier weight the engine uses at 32 px and
// below (the fish is Chief, the app icon and the start page's mascot), the small fish with the
// tray's other two eye states (assets/fish-small-working.svg, fish-small-waiting.svg), assets/fish-glyph.svg,
// the engine's small fish icon that the start page's school swims as, and
// ../ds-bot/src/client/cast-art.js, every creature a Bot can wear as SVG markup for the team
// window's marks. The engine is not part of this repository, so its folder is an argument.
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
const { CREATURE_IDS, eyes, EYE_STATES, parts, seedOf, svg } = await import(pathToFileURL(join(resolve(folder), 'sketch.mjs')).href)
const { iconParts } = await import(pathToFileURL(join(resolve(folder), 'icons.mjs')).href)
const assets = new URL('../assets/', import.meta.url)
const fish = (size, eyes = 'idle') => `${svg({ creature: 'uo', seed: seedOf('chief'), size, eyes })}\n`
writeFileSync(new URL('fish.svg', assets), fish(96))
writeFileSync(new URL('fish-small.svg', assets), fish(32))
writeFileSync(new URL('fish-small-waiting.svg', assets), fish(32, 'waiting'))
// The working fish glances back toward its tail. The engine's glance moves the eye toward the
// snout, where at tray size it runs into the outline and reads as a blot.
const [chiefEye] = parts({ creature: 'uo', seed: seedOf('chief'), size: 32 }).eyes
const [ahead] = eyes([chiefEye], 'working')
const ellipse = e => `<ellipse cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}" transform="rotate(${e.rotation} ${e.cx} ${e.cy})"`
const glancing = fish(32, 'working').replace(ellipse(ahead), ellipse({ ...ahead, cx: Math.round((2 * chiefEye.cx - ahead.cx) * 100) / 100 }))
if (glancing === fish(32, 'working')) throw new Error('fish-svg: the working eye was not found in the engine\'s fish')
writeFileSync(new URL('fish-small-working.svg', assets), glancing)
const glyph = iconParts('fish')
writeFileSync(new URL('fish-glyph.svg', assets), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${glyph.box} ${glyph.box}" fill="none" stroke="#1f1f1e" stroke-width="${glyph.width}" stroke-linecap="round" stroke-linejoin="round">${glyph.strokes.map(stroke => `<path d="${stroke.d}"/>`).join('')}${glyph.dots.map(dot => `<circle cx="${dot.cx}" cy="${dot.cy}" r="${dot.r}" fill="#1f1f1e" stroke="none"/>`).join('')}</svg>\n`)

// `vendor` stands for an external party, which no Bot is.
const CREATURES = CREATURE_IDS.filter(id => id !== 'vendor')
// Each creature in a few hand wobbles; a Bot wears the one its id picks (cast.js). Variant 0 of
// the fish is Chief's, the same fish as the app icon.
const VARIANTS = 4
const seedFor = (creature, variant) => (creature === 'uo' && variant === 0 ? seedOf('chief') : seedOf(`${creature}:${variant}`))
// Sizes the engine draws at the regular and the heavier stroke weight.
const SIZES = { regular: 96, small: 32 }

// A mark fills its square box: every creature is scaled by the same factor about the middle of
// what it draws, so line weights match across the cast. Engine paths are absolute M, L, C, Q
// and Z, so every number pair is a point.
const SCALE = 1.15
const num = n => Number(n.toFixed(1))
const POINT = /(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/gu
const points = d => [...d.matchAll(POINT)].map(([, x, y]) => [Number(x), Number(y)])
const move = (d, at) => d.replace(POINT, (_, x, y) => at([Number(x), Number(y)]).map(num).join(' '))
const washPoint = wash => ([x, y]) => [50 + wash.dx + wash.scale * (x - 50), 50 + wash.dy + wash.scale * (y - 50)]
const drawn = (creature, variant, size) => parts({ creature, seed: seedFor(creature, variant), size })

function creatureArt(creature) {
  const base = drawn(creature, 0, SIZES.regular)
  const all = [...points(base.outline.d), ...base.details.flatMap(detail => points(detail.d)), ...points(base.wash.d).map(washPoint(base.wash))]
  const [cx, cy] = [all.map(([x]) => x), all.map(([, y]) => y)].map(axis => (Math.min(...axis) + Math.max(...axis)) / 2)
  const fit = ([x, y]) => [50 + SCALE * (x - cx), 50 + SCALE * (y - cy)]
  const ellipse = (eye, fill) => (([x, y]) => `<ellipse cx="${num(x)}" cy="${num(y)}" rx="${num(eye.rx * SCALE)}" ry="${num(eye.ry * SCALE)}"${eye.rotation ? ` transform="rotate(${eye.rotation} ${num(x)} ${num(y)})"` : ''} fill="${fill}"/>`)(fit([eye.cx, eye.cy]))
  const eyeMarkup = eye => (eye.type === 'stroke'
    ? `<path d="${move(eye.d, fit)}" fill="none" stroke="var(--bt-ink)" stroke-width="${num(eye.width * SCALE)}" stroke-linecap="round"/>`
    : ellipse(eye, 'var(--bt-ink)'))
  if (base.outline.dash) throw new Error(`fish-svg: ${creature} has a dashed outline, which the marks do not draw`)
  return {
    wash: base.wash.color,
    // The silhouette for masks and the picker's ring, with the eyes as [cx, cy, width, height, tilt].
    body: move(base.body, fit),
    eyes: base.eyes.map(eye => [...fit([eye.cx, eye.cy]).map(num), num(2 * eye.rx * SCALE), num(2 * eye.ry * SCALE), eye.rotation]),
    ...(base.face ? { face: ellipse({ ...base.face, rotation: 0 }, 'var(--bt-card)') } : {}),
    // The outline doubles as the paper under the wash. Its eyes depend on the stroke weight.
    variants: Array.from({ length: VARIANTS }, (_, index) => {
      const [regular, small] = [SIZES.regular, SIZES.small].map(size => drawn(creature, index, size))
      return {
        wash: move(regular.wash.d, point => fit(washPoint(regular.wash)(point))),
        outline: move(regular.outline.d, fit),
        details: regular.details.map(detail => move(detail.d, fit)),
        eyes: Object.fromEntries(Object.entries({ regular, small }).map(([weight, p]) => [weight, Object.fromEntries(EYE_STATES.map(state => [state, eyes(p.eyes, state).map(eyeMarkup).join('')]))])),
      }
    }),
  }
}

const widths = Object.fromEntries(Object.entries(SIZES).map(([weight, size]) => {
  const p = drawn('scroll', 0, size)
  return [weight, { outline: num(p.outline.width * SCALE), detail: num(p.details[0].width * SCALE) }]
}))
const art = Object.fromEntries(CREATURES.map(creature => [creature, creatureArt(creature)]))
// A few of the engine's seedOf values, so the client's copy of it can be checked.
const seedCheck = Object.fromEntries(['chief', 'b-1', 'session-0001', 'Ünïcode bot'].map(id => [id, seedOf(id)]))
const module = `// Generated by app/scripts/fish-svg.mjs from uomure's avatar engine; do not edit.
// uomure's ink + wash cast in a 100-unit box. Per creature: its wash color, its silhouette and
// eyes ([cx, cy, width, height, tilt]) for masks and the picker, the face Daruma paints over its
// wash, and ${VARIANTS} hand wobbles, each with its wash, its ink outline and details, and its eyes in
// each of the engine's eye states at the regular and the 32 px-and-below stroke weight.
// CAST_WIDTHS are the ink's stroke widths at those weights; SEED_CHECK holds the engine's seedOf
// for a few ids.
export const CAST_VARIANTS = ${VARIANTS}
export const CAST_WIDTHS = ${JSON.stringify(widths)}
export const SEED_CHECK = ${JSON.stringify(seedCheck)}
export const CAST_ART = ${JSON.stringify(art)}
`
writeFileSync(new URL('../../ds-bot/src/client/cast-art.js', import.meta.url), module)
console.log(`fish-svg: wrote assets/fish.svg, assets/fish-small.svg, assets/fish-glyph.svg and ../ds-bot/src/client/cast-art.js (${CREATURES.length} creatures, ${(module.length / 1024).toFixed(0)} KB)`)
