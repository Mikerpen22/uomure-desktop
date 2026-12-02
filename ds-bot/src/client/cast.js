// Added by uomure: every Bot is drawn as a creature of uomure's ink + wash cast (cast-art.js,
// generated from uomure's avatar engine), wherever DS Bot drew one of its characters. Stored
// looks keep DS Bot's shape ids: each maps to one creature, so saved teams keep who they are,
// and new Bots store the creature's own id. The marks are flat: what a Bot is doing shows in
// its eyes.
import { CAST_ART, CAST_VARIANTS, CAST_WIDTHS } from './cast-art.js'
import { DOZE_MS } from './avatar/stage.js'

export const CHIEF_CREATURE = 'uo'
// The picker's order, with each creature's name. The scroll is a paper scroll, since Scroll
// already names scrolling in the translations.
export const CAST_LABELS = Object.freeze({
  uo: 'Fish', daruma: 'Daruma', scroll: 'Paper scroll', bag: 'Bag', shield: 'Shield', helmet: 'Helmet', gear: 'Gear', megaphone: 'Megaphone',
  onigiri: 'Onigiri', magnifier: 'Magnifier', box: 'Box', monitor: 'Monitor', house: 'House', flask: 'Flask', fan: 'Fan',
})
export const CAST_PICKER = Object.keys(CAST_LABELS)
export const isCreature = id => typeof id === 'string' && Object.hasOwn(CAST_LABELS, id)

// DS Bot's shape ids (its characters, legacy shapes and aliases) to the creature each one is
// drawn as. The whale is the Main Bot's, so it is Chief's fish; the fifteen shapes DS Bot gives
// Bots with no look of their own cover the other fourteen creatures, so those stay spread.
export const SHAPE_CREATURES = Object.freeze({
  whale: 'uo', dolphin: 'uo', seahorse: 'uo',
  star: 'fan', starfish: 'fan',
  moon: 'daruma', acorn: 'daruma', turtle: 'daruma',
  cloud: 'scroll', puffer: 'scroll',
  octopus: 'gear', wave: 'gear', crab: 'gear', jelly: 'gear', magnet: 'gear',
  spark: 'flask', gem: 'flask',
  bear: 'helmet', zed: 'helmet', saucer: 'helmet',
  puppy: 'bag',
  sprout: 'box',
  bloom: 'magnifier', hex: 'magnifier', ring: 'magnifier',
  squircle: 'monitor', cushion: 'monitor',
  gumdrop: 'onigiri', pebbles: 'onigiri',
  peanut: 'megaphone', beacon: 'megaphone',
  bunny: 'shield', plus: 'shield',
  kitty: 'house',
})
// Creatures a Bot gets when nothing names one: every one but Chief's fish.
const FALLBACKS = CAST_PICKER.filter(id => id !== CHIEF_CREATURE)

// The engine's seedOf: FNV-1a over UTF-16 code units, mapped to 1...2147483646.
export function seedOf(id) {
  let hash = 2166136261
  for (let index = 0; index < id.length; index += 1) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619) >>> 0
  return (hash % 2147483646) + 1
}
const pickFallback = text => FALLBACKS[seedOf(text) % FALLBACKS.length]

// Total: a creature id is itself, a DS Bot shape id is its table entry, and any other id (a
// shape a plugin registered) still gets a creature of its own.
export const creatureOf = shape => (isCreature(shape) ? shape : typeof shape === 'string' && Object.hasOwn(SHAPE_CREATURES, shape) ? SHAPE_CREATURES[shape] : pickFallback(String(shape ?? '')))

// A title or department that clearly names a team's function picks its creature. The first
// rule that matches wins, so Plant Ops is a helmet before Ops is a box.
const ROLE_RULES = [
  ['helmet', /\b(plant|factory|manufacturing|production)\b/iu],
  ['daruma', /\b(finance|financial|accounting|accountant|treasury|cfo|bookkeep\w*)\b/iu],
  ['scroll', /\b(legal|lawyer|counsel|compliance|contracts?)\b/iu],
  ['bag', /\b(procurement|purchasing|buyer|sourcing)\b/iu],
  ['shield', /\b(security|infosec|secops)\b/iu],
  ['gear', /\b(engineering|engineer|developer|software|devops)\b/iu],
  ['megaphone', /\b(sales|marketing|growth)\b/iu],
  ['onigiri', /\b(hr|human resources|people ops|recruit\w*|talent)\b/iu],
  ['flask', /(\br&d\b|\b(research|researcher|science|scientist|lab)\b)/iu],
  ['magnifier', /\b(quality|qa|tester|testing|audit|auditor)\b/iu],
  ['box', /\b(ops|operations|logistics|shipping|warehouse|supply chain)\b/iu],
  ['monitor', /(\bIT\b|\b(helpdesk|help desk|sysadmin|tech support)\b)/u],
  ['house', /\b(facilities|facility|maintenance|office manager)\b/iu],
  ['fan', /\b(executive|exec|ceo|coo|president|chief of staff)\b/iu],
]
export const creatureForText = text => (typeof text === 'string' ? ROLE_RULES.find(([, rule]) => rule.test(text))?.[0] : undefined)
// A Bot's title (its label), then its name.
export const roleCreature = ({ role, name } = {}) => creatureForText(role) ?? creatureForText(name)
// The creature a new Bot starts with: its title's, else one its name picks.
export const startCreature = ({ role, name } = {}) => roleCreature({ role, name }) ?? pickFallback(String(name ?? ''))
// A department is its creature wherever it is named: the one its name calls for, else a fixed
// one its name picks, never Chief's fish.
export const departmentCreature = name => creatureForText(name) ?? pickFallback(String(name ?? ''))

// The smallest a creature is drawn. Below it the eyes and wobble no longer read, so a place
// that small names the department or the Bot in words alone.
export const CAST_FLOOR = 16

// Which of the creature's wobbles a Bot wears. A look with no Bot behind it (the brand, the
// picker) wears the first, which for the fish is the app icon's.
export const variantOf = id => (id === undefined || id === null ? 0 : seedOf(String(id)) % CAST_VARIANTS)

// The avatar engine draws heavier strokes at 32 px and below.
const SMALL_AT = 32
// Mark states (mark-states.js) to the engine's eye states: the engine's `waiting` is a Bot that
// needs the person, which DS Bot calls `alert`; DS Bot's `waiting` is work handed on.
export const CAST_EYES = Object.freeze({
  thinking: 'working', searching: 'working', working: 'working', sending: 'working', orbit: 'working', background: 'working', waiting: 'working',
  alert: 'waiting', failed: 'blocked', done: 'done', replied: 'done',
})
const eyeState = state => CAST_EYES[state] ?? 'idle'

const ink = (d, width) => `<path d="${d}" fill="none" stroke="var(--bt-ink)" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
const markupCache = new Map()
// SVG markup for a 100-unit box. A mark that may doze (`doze`) also carries its asleep eyes,
// which the page shows instead of the idle ones once nobody has touched it for a while.
export function castMarkup(creature, { variant = 0, state = 'idle', size = 36, doze = false } = {}) {
  const weight = size <= SMALL_AT ? 'small' : 'regular'
  const eyes = eyeState(state)
  const key = `${creature}|${variant}|${eyes}|${weight}|${doze && eyes === 'idle'}`
  let markup = markupCache.get(key)
  if (markup === undefined) {
    const art = CAST_ART[creature]
    const drawn = art.variants[variant]
    const widths = CAST_WIDTHS[weight]
    const eyeArt = drawn.eyes[weight]
    markup = `<path d="${drawn.outline}" fill="var(--bt-card)"/><path d="${drawn.wash}" fill="${art.wash}" fill-opacity="var(--bt-cast-wash,1)"/>${art.face ?? ''}`
      + ink(drawn.outline, widths.outline) + drawn.details.map(d => ink(d, widths.detail)).join('')
      + (doze && eyes === 'idle' ? `<g class="bt-cast-awake">${eyeArt.idle}</g><g class="bt-cast-asleep">${eyeArt.asleep}</g>` : eyeArt[eyes])
    markupCache.set(key, markup)
  }
  return markup
}

// The silhouette, as characters.js draws a shape, for masks and the picker's selection ring.
const defs = new Map()
export function castDef(creature) {
  let def = defs.get(creature)
  if (def === undefined) {
    const art = CAST_ART[creature]
    def = Object.freeze({ label: CAST_LABELS[creature], size: 100, path: art.body, layers: '', eyes: art.eyes })
    defs.set(creature, def)
  }
  return def
}

// Once nobody has touched the window for DOZE_MS, as long as DS Bot's marks wait before they
// doze, idle marks that may doze close their eyes.
let dozeWatch = false
export function watchDoze() {
  if (dozeWatch || typeof window === 'undefined' || typeof document === 'undefined') return
  dozeWatch = true
  let timer
  const wake = () => {
    clearTimeout(timer)
    if (document.body) delete document.body.dataset.btDoze
    timer = setTimeout(() => { if (document.body) document.body.dataset.btDoze = '' }, DOZE_MS)
  }
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focus']) window.addEventListener(type, wake, { passive: true })
  wake()
}
