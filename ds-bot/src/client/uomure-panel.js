// Added for uomure: a group's uomure switch and, while it is on, the commit gate: the
// protocol's digest, what was committed, kept out or is waiting for a person, each
// member's role and limit, how much room context each member's model last received next to
// what DS Bot alone would have sent, and how many lines claiming another sender were dropped. The panel's copy is English until uomure's interface is
// localized (M5).
import { createElement as h, useEffect, useState } from 'react'
import { call } from './api.js'
import { Switch } from './bot-settings.js'

const POLL_MS = 2000
const LIMIT_WIDTH = { width: 64, flex: 'none', minWidth: 0 }
const ROLE_WIDTH = { width: 112, flex: 'none', minWidth: 0 }
const NAME = { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }

const STATUS_TEXT = {
  paused: 'Paused: the uomure protocol is not running, so members wait and nothing is committed.',
  refused: 'Stopped: the protocol file does not match the version that was benchmarked.',
}

// A field that saves when it is left or Enter is pressed, and shows the saved value again
// when the Host refuses.
function SavedInput({ value, label, placeholder, type = 'text', style, disabled, onSave }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  const commit = () => { if (draft !== value) onSave(draft).catch(() => setDraft(value)) }
  return h('input', {
    className: 'bt-input', type, value: draft, placeholder, 'aria-label': label, disabled, style,
    ...(type === 'number' ? { min: 0, step: 'any', inputMode: 'decimal' } : {}),
    onChange: event => setDraft(event.target.value),
    onBlur: commit,
    onKeyDown: (event) => { if (event.key === 'Enter') event.currentTarget.blur() },
  })
}

export function UomurePanel({ room, readOnly = false }) {
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    const read = () => call('uomure-room', { roomId: room.id }).then(
      (next) => { if (current) setView(next) },
      () => {},
    )
    void read()
    const timer = setInterval(read, POLL_MS)
    return () => { current = false; clearInterval(timer) }
  }, [room.id])
  const send = (endpoint, body) => call(endpoint, { roomId: room.id, ...body }).then(
    (next) => { setView(next); setError('') },
    (failure) => { setError(failure?.message ?? String(failure)); throw failure },
  )
  const on = view !== null && view.status !== 'off'
  const gate = view?.gate
  const lines = gate ? [...gate.waiting, ...gate.committed, ...gate.kept] : []
  return h('div', { className: 'bt-uomure' },
    h('div', { className: 'bt-members-head' },
      h('div', { className: 'bt-section-title' }, 'uomure'),
      h(Switch, { on, label: 'uomure protocol', disabled: readOnly || view === null, onChange: next => send('uomure-set', { on: next }).catch(() => {}) })),
    error ? h('div', { className: 'bt-secret-error', role: 'alert' }, error) : null,
    on && STATUS_TEXT[view.status] ? h('div', { className: 'bt-kv', role: 'status' }, h('span', null, STATUS_TEXT[view.status])) : null,
    on && view.status === 'live' && view.headline ? h('div', { className: 'bt-kv' }, h('span', null, view.headline)) : null,
    lines.map(line => h('div', { key: line, className: 'bt-kv' }, h('span', null, line))),
    on && view.dropped > 0 ? h('div', { className: 'bt-kv' }, h('span', null, `Dropped ${view.dropped} ${view.dropped === 1 ? 'line' : 'lines'} claiming another sender.`)) : null,
    on ? view.bots.filter(bot => bot.tokens).map(bot => h('div', { key: `tokens-${bot.id}`, className: 'bt-kv' },
      h('span', null, `${bot.name} read ${bot.tokens.uomure.toLocaleString('en-US')} tokens of the group, ${bot.tokens.without.toLocaleString('en-US')} without uomure.`))) : null,
    on ? view.bots.map(bot => h('div', { key: bot.id, className: 'bt-kv', style: { alignItems: 'center', marginTop: 6 } },
      h('span', { style: NAME }, bot.name),
      h(SavedInput, { value: bot.role, label: `${bot.name}'s role`, placeholder: 'No role', style: ROLE_WIDTH, disabled: readOnly, onSave: role => send('uomure-limits', { botId: bot.id, role }) }),
      h(SavedInput, {
        value: bot.limit === 0 ? '' : String(bot.limit), type: 'number', label: `${bot.name}'s limit in ${view.unit}`, placeholder: 'Always ask', style: LIMIT_WIDTH, disabled: readOnly,
        onSave: limit => send('uomure-limits', { botId: bot.id, limit: limit === '' ? 0 : Number(limit) }),
      }))) : null,
    on ? h('div', { className: 'bt-kv', style: { alignItems: 'center', marginTop: 6 } },
      h('span', null, 'Limits in'),
      h(SavedInput, { value: view.unit, label: 'Limit unit', style: LIMIT_WIDTH, disabled: readOnly, onSave: unit => send('uomure-limits', { unit }) })) : null)
}
