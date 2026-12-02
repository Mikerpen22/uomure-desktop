// Added for uomure: draws the school (school.js), Chief and the team on the start page, in one
// requestAnimationFrame loop that moves only transforms and opacity and stops while the window is
// hidden. start.js says what the start is doing; nothing here runs on a script of its own.
// Reduced motion draws no fish, and the team appears in its row.
import { CAST, FISH, INK } from './cast.js'
import { createSchool, teamLayout } from './school.js'

const SVG = 'http://www.w3.org/2000/svg'
const STEP = 1 / 60
// Chief, in CSS px of the stage: the school circles it and fans out beside it.
export const CHIEF = { x: 360, y: 128, size: 60 }
// Where the row of teammates lies, and how far above the stage's bottom they sleep.
const ROW_Y = 262
const BAND_FROM_BOTTOM = 140
// The school circles Chief this long after the window shows before it fans out for a card.
export const ARRIVE_MS = 1250
// Chief wakes this long after the window shows.
const WAKE_MS = 700
// The reel ends here even if a fish is slow: the main process shows the team window by itself
// a little later (start-window.mjs FALLBACK_MS).
export const REEL_MAX_MS = 3000
const BLINK_CLOSE_MS = 70
const BLINK_OPEN_MS = 80
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v)
// A critically damped spring's step response at `ms` for a response time `resp` s: no overshoot.
export const settle = (ms, resp = 0.4) => { const w = (2 * Math.PI) / resp, t = Math.max(0, ms) / 1000; return 1 - (1 + w * t) * Math.exp(-w * t) }

function node(name, attrs = {}) {
  const el = document.createElementNS(SVG, name)
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value))
  return el
}
const eyeShape = shape => (typeof shape[0] === 'string'
  ? node('path', { d: shape[0], 'stroke-width': shape[1], class: 'ink' })
  : node('ellipse', { cx: shape[0], cy: shape[1], rx: shape[2], ry: shape[3], ...(shape[4] ? { transform: `rotate(${shape[4]} ${shape[0]} ${shape[1]})` } : {}), class: 'pupil' }))

/** One creature of the cast, with its eyes in every state; data-eyes picks the ones that show. */
export function avatar(creature, size) {
  const art = CAST[creature] ?? CAST.uo
  const svg = node('svg', { class: 'av', viewBox: '0 0 100 100', width: size, height: size, 'data-eyes': 'asleep', 'aria-hidden': 'true' })
  svg.append(node('path', { d: art.outline, class: 'paper' }), node('path', { d: art.fill, fill: art.wash, class: 'wash' }))
  if (art.face) svg.append(node('ellipse', { cx: art.face[0], cy: art.face[1], rx: art.face[2], ry: art.face[3], class: 'paper' }))
  svg.append(node('path', { d: art.outline, 'stroke-width': INK.outline, class: 'ink' }), ...art.details.map(d => node('path', { d, 'stroke-width': INK.detail, class: 'ink' })))
  for (const [state, shapes] of Object.entries(art.eyes)) {
    const eyes = node('g', { class: 'eyes', 'data-state': state })
    eyes.append(...shapes.map(eyeShape))
    svg.append(eyes)
  }
  return svg
}

function fishGlyph() {
  const svg = node('svg', { viewBox: `0 0 ${FISH.box} ${FISH.box}`, width: 13, height: 13, 'aria-hidden': 'true' })
  // Not `.ink`: its `fill: none` would beat the wash's fill attribute; `.fish .wash` draws the stroke.
  svg.append(node('path', { d: FISH.d, fill: CAST.uo.wash, 'stroke-width': FISH.width, class: 'wash' }), node('circle', { cx: FISH.eye[0], cy: FISH.eye[1], r: FISH.eye[2], class: 'pupil' }))
  return svg
}

// Eyes change with a blink: the old ones close, the new ones open. Reduced motion swaps them.
function blinker(svg, reduced) {
  let shown = svg.dataset.eyes
  let run = 0
  return (state) => {
    if (state === shown) return
    shown = state
    const mine = (run += 1)
    const open = svg.querySelector(`.eyes[data-state="${svg.dataset.eyes}"]`)
    if (reduced() || !open) { svg.dataset.eyes = state; return }
    open.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(.08)' }], { duration: BLINK_CLOSE_MS, easing: 'ease-in' }).finished.catch(() => {}).finally(() => {
      if (mine !== run) return
      svg.dataset.eyes = state
      svg.querySelector(`.eyes[data-state="${state}"]`)?.animate([{ transform: 'scaleY(.08)' }, { transform: 'scaleY(1)' }], { duration: BLINK_OPEN_MS, easing: 'ease-out' })
    })
  }
}

/**
 * @param {{ root: HTMLElement, reduced: () => boolean, begin: Promise<unknown>, resume: boolean }} options
 */
export function createPond({ root, reduced, begin, resume }) {
  const width = root.clientWidth || 720
  const school = createSchool({ chief: CHIEF, width })
  const fishLayer = document.createElement('div')
  fishLayer.className = 'school'
  const glyph = fishGlyph()
  const fish = Array.from({ length: school.count }, () => {
    const el = document.createElement('div')
    el.className = 'fish'
    el.append(glyph.cloneNode(true))
    return el
  })
  fishLayer.append(...fish)
  const chief = document.createElement('div')
  chief.className = 'chief'
  const chiefSvg = avatar('uo', CHIEF.size)
  chief.append(chiefSvg)
  const teamLayer = document.createElement('div')
  teamLayer.className = 'team'
  root.append(fishLayer, chief, teamLayer)
  const chiefEyes = blinker(chiefSvg, reduced)

  let mode = 'orbit'
  let eyes = 'working'
  let started = null
  let awake = false
  let team = []
  let reelAt = null
  let reelDone = () => {}
  let acc = 0
  let last = 0
  let raf = 0
  let stopped = false

  const since = () => (started === null ? 0 : performance.now() - started)
  // The school circles Chief while it arrives, then goes where the start wants it.
  const want = () => (mode === 'rest' && since() < ARRIVE_MS ? 'orbit' : mode)

  function placeTeam(now) {
    const r0 = reelAt ?? now
    team.forEach((mate, g) => {
      const c = school.carry[g], at = school.arrived[g]
      if (reduced()) {
        const shown = now - r0 - g * 60
        mate.el.style.opacity = String(clamp01(shown / 200))
        mate.el.style.transform = `translate(${(school.slots[g].x - 20).toFixed(1)}px,${(school.slots[g].y - 20).toFixed(1)}px)`
        mate.eyes(shown >= 0 ? 'done' : 'asleep')
        return
      }
      const shown = now - r0 - g * 35
      const woke = at === null ? -1 : school.t - at
      const scale = woke < 0 ? 0.55 : 0.55 + 0.45 * settle(woke)
      mate.el.style.opacity = String(woke < 0 ? 0.5 * clamp01(shown / 200) : 1)
      mate.el.style.transform = `translate(${(c.x - 20).toFixed(1)}px,${(c.y - 20).toFixed(1)}px) scale(${scale.toFixed(3)})`
      mate.eyes(school.settled !== null && school.t >= school.settled + g * 40 ? 'done' : at === null ? 'asleep' : 'idle')
    })
  }

  function frame(now) {
    raf = 0
    if (stopped || document.hidden) return
    const dt = last ? Math.min(0.1, (now - last) / 1000) : STEP
    last = now
    if (started !== null && !awake && since() >= WAKE_MS) { awake = true; chiefEyes(eyes) }
    const still = reduced()
    fishLayer.hidden = still
    if (!still && started !== null) {
      school.mode = want()
      acc += dt
      while (acc >= STEP) { school.step(STEP); acc -= STEP }
    }
    if (!still) {
      for (let i = 0; i < school.count; i += 1) {
        const h = school.head[i]
        fish[i].style.transform = `translate(${school.x[i].toFixed(1)}px,${school.y[i].toFixed(1)}px) rotate(${h.toFixed(3)}rad) scaleY(${Math.abs(h) > Math.PI / 2 ? -1 : 1})`
        fish[i].style.opacity = String(school.alpha[i])
      }
    }
    if (team.length) placeTeam(now)
    if (reelAt !== null && (now - reelAt >= REEL_MAX_MS || (still ? now - reelAt >= team.length * 60 + 200 : school.settled !== null))) reelDone()
    // Until the window shows, one frame draws Chief asleep and the school off to the left.
    if (started !== null) raf = requestAnimationFrame(frame)
  }
  const wakeLoop = () => { if (!raf && !stopped && !document.hidden) { last = 0; raf = requestAnimationFrame(frame) } }
  document.addEventListener('visibilitychange', wakeLoop)

  begin.then(() => {
    started = performance.now() - (resume ? ARRIVE_MS + WAKE_MS : 0)
    // A reloaded page shows the school where it would be by now.
    if (resume) { school.mode = want(); for (let k = 0; k < 120; k += 1) school.step(STEP) }
    wakeLoop()
  })
  wakeLoop()

  return {
    /** Where the school goes: orbit, rest (the wings) or out (to the team's address). */
    mode(next) { mode = next },
    /** Chief's eyes, once it is awake. */
    eyes(state) { eyes = state; if (awake) chiefEyes(state) },
    /** Chief's box in the page, for the team window to take over at the hand-off. */
    chiefBox() { const box = chiefSvg.getBoundingClientRect(); return { x: box.left, y: box.top, size: box.width } },
    /**
     * The team is known: each teammate sleeps above the status line until its group of fish
     * wakes it and tows it into the row. Resolves once the row has come to rest.
     * @param {string[]} creatures
     */
    reel(creatures) {
      if (reelAt !== null) return Promise.resolve()
      const height = root.clientHeight || 540
      const { slots, seats } = teamLayout(creatures.length, { width, row: ROW_Y, band: height - BAND_FROM_BOTTOM })
      team = creatures.map((creature) => {
        const el = document.createElement('div')
        el.className = 'mate'
        el.style.opacity = '0'
        const svg = avatar(creature, 40)
        el.append(svg)
        teamLayer.append(el)
        return { el, eyes: blinker(svg, reduced) }
      })
      school.team(seats, slots)
      mode = creatures.length ? 'reel' : 'orbit'
      reelAt = performance.now()
      return new Promise((resolve) => {
        if (!creatures.length) { resolve(); return }
        reelDone = () => { reelDone = () => {}; resolve() }
        wakeLoop()
      })
    },
    /** The hand-off is over: the loop stops. */
    stop() { stopped = true; if (raf) cancelAnimationFrame(raf); raf = 0 },
  }
}
