// Added by uomure: Chief's mark is uomure's 2D ink fish (fish-art.js, generated from uomure's
// avatar engine), drawn wherever DS Bot drew its whale. The fish has no 3D model: what the Bot
// is doing shows in its eye, and the other characters keep the live layer.
import { FISH_ART, FISH_BODY, FISH_EYE } from './fish-art.js'

// The stored shape of the team's first Main Bot (MAIN_LOOK). Bots keep it, so saved teams and
// the picker slot stay as they are; only the drawing changes.
export const FISH_SHAPE = 'whale'
// The silhouette for masks and the picker's selection ring, with the eye cut out.
export const FISH_DEF = Object.freeze({ label: 'Fish', size: 100, path: FISH_BODY, layers: '', eyes: [FISH_EYE] })

// The avatar engine draws heavier strokes at 32 px and below.
const SMALL_AT = 32
// Mark states (mark-states.js) to the engine's eye states: `waiting` there is a Bot that needs
// the person, which DS Bot calls `alert`.
const EYES = {
  thinking: 'working', searching: 'working', working: 'working', sending: 'working', orbit: 'working', background: 'working', waiting: 'working',
  alert: 'waiting', failed: 'blocked', done: 'done', replied: 'done',
}

export function fishMarkup(state, size) {
  const art = FISH_ART[size <= SMALL_AT ? 'small' : 'regular']
  return art.body + art.eyes[EYES[state] ?? 'idle']
}
