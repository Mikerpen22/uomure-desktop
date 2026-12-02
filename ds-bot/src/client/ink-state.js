// Added for uomure: an empty, loading or failed view says so with a creature's eyes, a line on
// what happened, at most one line on what to do, and at most one action. Chief speaks for the
// team unless a teammate is named.
import { createElement as h } from 'react'
import { BotMark, ChiefMark } from './mark.js'

export function InkState({ bot, state = 'idle', title, line, action, size = 72 }) {
  return h('div', { className: 'bt-ink-state', role: state === 'failed' ? 'alert' : 'status' },
    bot ? h(BotMark, { bot, size, state }) : h(ChiefMark, { size, state }),
    h('span', { className: 'bt-ink-state-title' }, title),
    line ? h('span', { className: 'bt-ink-state-line' }, line) : null,
    action ?? null)
}
