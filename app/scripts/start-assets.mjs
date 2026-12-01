// Modified for uomure: the start page's mascot is uomure's fish from assets/fish.svg.
// Writes the generated blocks of the start page in src/start from the plugin's client modules
// in ../ds-bot (read only, as scripts/icon.mjs does):
// - start.html, between <!-- whale --> markers: uomure's fish from assets/fish.svg, cut at the
//   narrow of the tail into two copies so the tail can move on its own. The clips are
//   st-tail-cut and st-torso-cut; the colors are start.css's --fish-* variables.
// - start.css, between /* tokens */ markers: the DeepSeek theme's light and dark colors.
// - start.css, between /* springs */ markers: motion.js's springs as linear() curves.
// - ../page-card.css, between the same two markers: the same colors and springs, scoped to the
//   card that the team window shows in place of a message box, so that the page's own are kept.
// Usage: node scripts/start-assets.mjs [--check]   (--check exits 1 when a block is stale and
// writes nothing)
import { readFileSync, writeFileSync } from 'node:fs'
import { INKS } from '../../ds-bot/src/client/inks.js'
import { allThemes, themeCss } from '../../ds-bot/src/client/themes.js'

const client = new URL('../../ds-bot/src/client/', import.meta.url)
const page = new URL('../src/start/', import.meta.url)

const THEME_TOKENS = ['--bt-main', '--bt-card', '--bt-ink', '--bt-ink-2', '--bt-line', '--bt-line-2', '--bt-hover', '--bt-accent', '--bt-accent-ink']
// The status colors are the same in both modes; the plugin's base sheet defines them.
const BASE_TOKENS = ['--bt-green', '--bt-danger']
const SPRINGS = ['shape', 'tap', 'pop', 'stretch', 'list']
// The layer of the team window's card (preload.cjs).
const CARD_SCOPE = '.dsb-card-layer'

// The start page's fish, from assets/fish.svg, scaled up to fill the box the whale filled. Its
// colors are the start page's --fish-* variables, so it follows the light and dark modes. The
// eye takes the hooks whale.js moves: .bt-eye open, .bt-eye-happy arcs on the same spot, inside
// #gaze, which follows the pointer. Two copies cut at the narrow of the tail, #tail and #torso,
// let the tail beat on its own; #tail turns about the --fish pivot that start.css names.
const FISH_SCALE = 1.18
const FISH_CENTER = [49.75, 51.55]
// The narrow of the tail, in the fish's own box: start.css's #tail transform-origin is this
// point after FISH_SCALE (26.1px 49.9px).
const FISH_PIVOT = [29.5, 51.5]
const toBox = ([x, y]) => [50 + FISH_SCALE * (x - FISH_CENTER[0]), 50 + FISH_SCALE * (y - FISH_CENTER[1])]
const num = n => Number(n.toFixed(2))

function rig() {
  const source = readFileSync(new URL('../../assets/fish.svg', page), 'utf8')
  const eye = /<ellipse cx="([\d.-]+)" cy="([\d.-]+)" rx="([\d.-]+)" ry="([\d.-]+)" transform="rotate\(([\d.-]+) [^"]*\)"[^>]*\/>/u.exec(source)
  if (eye === null) throw new Error('assets/fish.svg: expected one ellipse eye')
  const body = source.replace(/^[\s\S]*?<svg[^>]*>/u, '').replace(/<\/svg>\s*$/u, '').replace(eye[0], '')
    .replaceAll('fill="#ffffff"', 'fill="var(--fish-fill)"')
    .replaceAll('"#1f1f1e"', '"var(--fish-ink)"')
    .replace('fill-opacity="1"', 'fill-opacity="var(--fish-wash)"')
  const [cx, cy] = toBox([Number(eye[1]), Number(eye[2])]).map(num)
  const [w, h] = [2 * Number(eye[3]), 2 * Number(eye[4])].map(n => num(n * FISH_SCALE))
  const at = `translate(${cx} ${cy}) rotate(${eye[5]})`
  const eyes = `<g id="gaze" class="bt-gaze"><g id="eye-pair" class="bt-eyes" fill="var(--fish-ink)">`
    + `<g transform="${at}"><rect class="bt-eye" x="${num(-w / 2)}" y="${num(-h / 2)}" width="${w}" height="${h}" rx="${num(w / 2)}"/></g>`
    + `<g transform="${at}"><path class="bt-eye-happy" opacity="0" d="M${num(-w * 0.62)} ${num(h * 0.14)}Q0 ${num(-h * 0.42)} ${num(w * 0.62)} ${num(h * 0.14)}" fill="none" stroke="var(--fish-ink)" stroke-width="${num(w * 0.5)}" stroke-linecap="round"/></g></g></g>`
  const scale = `translate(50 50) scale(${FISH_SCALE}) translate(${-FISH_CENTER[0]} ${-FISH_CENTER[1]})`
  // The tail copy reaches past the cut under the torso, so a beat opens no gap.
  const [pivotX] = toBox(FISH_PIVOT).map(num)
  return `<svg class="whale-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs>`
    + `<clipPath id="st-tail-cut" clipPathUnits="userSpaceOnUse"><path d="M-100 -100H${num(pivotX + 3)}V200H-100Z"/></clipPath>`
    + `<clipPath id="st-torso-cut" clipPathUnits="userSpaceOnUse"><path d="M${num(pivotX - 0.5)} -100H200V200H${num(pivotX - 0.5)}Z"/></clipPath>`
    + `<g id="fish-layers" transform="${scale}">${body}</g></defs>`
    + '<g class="bt-b"><g id="tail"><use href="#fish-layers" clip-path="url(#st-tail-cut)"/></g>'
    + `<g id="torso"><use href="#fish-layers" clip-path="url(#st-torso-cut)"/></g>${eyes}</g></svg>`
}

const rules = css => [...css.matchAll(/\{([^}]*)\}/gu)].map(([, body]) => new Map(body.split(';').filter(Boolean).map(item => item.split(/:(.*)/su).slice(0, 2))))
// The start page carries no skin variables, so a surface color that the app writes as
// `var(--bt-skin-main, #fcfcfc)` is copied at its theme fallback here.
const themeFallback = value => {
  const wrapped = /^var\(\s*--[\w-]+\s*,\s*([\s\S]+)\)$/u.exec(value)
  return wrapped === null ? value : wrapped[1].trim()
}
function pick(vars, names, from) {
  return names.map((name) => {
    if (!vars.has(name)) throw new Error(`${from} no longer sets ${name}`)
    return `${name}:${themeFallback(vars.get(name))}`
  }).join(';')
}

function tokens(scope = ':root') {
  const [light, dark] = rules(themeCss(allThemes().deepseek))
  const base = readFileSync(new URL('styles.js', client), 'utf8').match(/^body\{(--bt-[^}]*)\}$/mu)
  if (!base) throw new Error('styles.js: the base body rule was not found')
  const [ink, inkDark] = INKS.deepseek
  return [
    '/* Generated from the DeepSeek theme in ds-bot/src/client/themes.js, inks.js and styles.js by scripts/start-assets.mjs; do not edit. */',
    `${scope}{color-scheme:light dark;${pick(light, THEME_TOKENS, 'themeCss')};--bt-ink-deepseek:${ink};${pick(rules(`{${base[1]}}`)[0], BASE_TOKENS, 'styles.js')}}`,
    `@media (prefers-color-scheme:dark){${scope}{${pick(dark, THEME_TOKENS, 'themeCss')};--bt-ink-deepseek:${inkDark}}}`,
  ]
}

// motion.js imports React for its hooks; its springs are plain arithmetic, so the module runs
// here with the React names stubbed out and its own modules imported from their files.
async function motion() {
  const source = readFileSync(new URL('motion.js', client), 'utf8')
  const imports = source.match(/^import .*$/gmu) ?? []
  const react = imports.map(line => line.match(/^import \{([^}]*)\} from 'react'\r?$/u)).filter(Boolean)
  const others = imports.filter(line => !/from 'react'\r?$/u.test(line))
  if (react.length !== 1 || !others.every(line => / from '\.\/[\w-]+\.js'\r?$/u.test(line))) {
    throw new Error('motion.js: expected one import from react and the rest from ./ modules')
  }
  let code = source.replace(react[0][0], `const {${react[0][1].replaceAll(' as ', ': ')}} = {}`)
  for (const line of others) code = code.replace(line, line.replace(/'\.\/([\w-]+\.js)'/u, (_, file) => `'${new URL(file, client).href}'`))
  return import(`data:text/javascript,${encodeURIComponent(code)}`)
}

async function springs(scope = ':root') {
  const curves = await motion()
  return [
    '/* Generated from ds-bot/src/client/motion.js by scripts/start-assets.mjs; do not edit. */',
    `${scope} {`,
    ...SPRINGS.flatMap((name) => {
      const curve = curves[`SPRING_${name.toUpperCase()}`]
      if (!curve) throw new Error(`motion.js no longer exports SPRING_${name.toUpperCase()}`)
      return [`  --spring-${name}: ${curve.easing};`, `  --spring-${name}-ms: ${curve.duration}ms;`]
    }),
    '}',
  ]
}

// Replaces what lies between the two markers; a block of lines takes the file's own line ends,
// which git may have turned into CRLF on checkout.
function between(text, open, close, block) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const body = Array.isArray(block) ? `${eol}${block.join(eol)}${eol}` : block
  const a = text.indexOf(open)
  const b = text.indexOf(close, a + open.length)
  if (a < 0 || b < 0) throw new Error(`markers ${open} ${close} not found`)
  return `${text.slice(0, a + open.length)}${body}${text.slice(b)}`
}

const files = {
  'start.html': html => between(html, '<!-- whale -->', '<!-- /whale -->', rig()),
  'start.css': async css => between(between(css, '/* tokens */', '/* /tokens */', tokens()), '/* springs */', '/* /springs */', await springs()),
  '../page-card.css': async css => between(between(css, '/* tokens */', '/* /tokens */', tokens(CARD_SCOPE)), '/* springs */', '/* /springs */', await springs(CARD_SCOPE)),
}
const check = process.argv.includes('--check')
const stale = []
for (const [name, generate] of Object.entries(files)) {
  const file = new URL(name, page)
  const text = readFileSync(file, 'utf8')
  const next = await generate(text)
  if (next === text) continue
  stale.push(name)
  if (!check) writeFileSync(file, next)
}
if (check && stale.length) {
  console.error(`start page: stale generated blocks in ${stale.join(', ')}; run node scripts/start-assets.mjs`)
  process.exit(1)
}
console.log(check ? 'start page: generated blocks are current' : stale.length ? `start page: wrote ${stale.join(', ')}` : 'start page: nothing to write')
