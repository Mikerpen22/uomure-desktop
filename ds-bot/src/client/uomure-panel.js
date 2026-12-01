// Added for uomure: a group's uomure switch and, while it is on, what the protocol sees of
// the room. Observe-only (M1): the room's prompts and wake rules stay DS Bot's own. The
// panel's copy is English until uomure's interface is localized (M5).
import { createElement as h, useEffect, useState } from 'react'
import { call } from './api.js'
import { Switch } from './bot-settings.js'

const POLL_MS = 2000

const STATUS_TEXT = {
  paused: 'Paused: the uomure protocol is not running.',
  refused: 'Stopped: the protocol file does not match the version that was benchmarked.',
}

export function UomurePanel({ room, readOnly = false }) {
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    const read = () => call('uomure-room', { roomId: room.id }).then(
      (next) => { if (current) { setView(next); setError('') } },
      () => {},
    )
    void read()
    const timer = setInterval(read, POLL_MS)
    return () => { current = false; clearInterval(timer) }
  }, [room.id])
  const on = view !== null && view.status !== 'off'
  const toggle = next => call('uomure-set', { roomId: room.id, on: next }).then(setView, failure => setError(failure?.message ?? String(failure)))
  return h('div', { className: 'bt-uomure' },
    h('div', { className: 'bt-members-head' },
      h('div', { className: 'bt-section-title' }, 'uomure'),
      h(Switch, { on, label: 'uomure protocol', disabled: readOnly || view === null, onChange: toggle })),
    error ? h('div', { className: 'bt-secret-error', role: 'alert' }, error) : null,
    on && STATUS_TEXT[view.status] ? h('div', { className: 'bt-kv', role: 'status' }, h('span', null, STATUS_TEXT[view.status])) : null,
    on && view.status === 'live' && view.headline ? h('div', { className: 'bt-kv' }, h('span', null, view.headline)) : null,
    on ? view.bots.filter(bot => bot.uomure !== null || bot.room !== null).map(bot => h('div', { key: bot.id, className: 'bt-kv' },
      h('span', null, bot.name),
      h('span', null, `uomure would send ${bot.uomure ?? '–'} tokens; this room sends ${bot.room ?? '–'}`))) : null)
}
