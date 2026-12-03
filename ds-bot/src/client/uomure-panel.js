// Added for uomure: a group's uomure switch and, while it is on, the commit gate: the
// protocol's digest, what was committed, kept out or is waiting for a person, each
// member's creature, role and limit, and how many lines claiming another sender were dropped. A
// member's name opens its lens: what it read on its latest turn, what was kept out of it,
// and how much room context its model received next to what DS Bot alone would have sent.
// A teammate reads the panel without the owner's switch, limits and unit, and a lens line
// from a department they are not in is only its departments.
// The panel's copy is English until uomure's interface is localized (M5).
import { createElement as h, useEffect, useState } from 'react'
import { call } from './api.js'
import { Switch } from './bot-settings.js'
import { BotMark } from './mark.js'
import { LockIcon } from './uomure-audience.js'

const POLL_MS = 2000
const LIMIT_WIDTH = { width: 64, flex: 'none', minWidth: 0 }
const ROLE_WIDTH = { width: 112, flex: 'none', minWidth: 0 }
const NAME = { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: 0, border: 0, background: 'none', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer' }
const LENS = { display: 'grid', gap: 2, margin: '4px 0 8px', paddingLeft: 10, borderLeft: '2px solid var(--bt-line)' }
const LENS_LINE = { overflowWrap: 'anywhere' }

const STATUS_TEXT = {
  paused: 'Paused: the uomure protocol is not running, so members wait and nothing is committed.',
  refused: 'Stopped: the protocol file does not match the version that was benchmarked.',
}

function Lens({ lens }) {
  if (lens === null) return h('div', { style: LENS }, h('span', { className: 'bt-note' }, 'No turn yet.'))
  return h('div', { style: LENS },
    h('span', null, lens.head),
    lens.read.map((line, index) => (typeof line === 'string'
      ? h('span', { key: `r${index}`, style: LENS_LINE }, line)
      : h('span', { key: `r${index}`, className: 'bt-note' }, h(LockIcon), line.hidden))),
    lens.keptOut.length > 0 ? h('span', { className: 'bt-note', style: { marginTop: 4 } }, 'Kept out') : null,
    lens.keptOut.map((line, index) => h('span', { key: `k${index}`, style: LENS_LINE }, line)),
    lens.model ? h('span', { className: 'bt-note', style: { marginTop: 4 } }, lens.model) : null)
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

export function UomurePanel({ room, roster, readOnly = false }) {
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [lensOf, setLensOf] = useState(null)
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
  const owner = roster?.uomurePerson === undefined
  return h('div', { className: 'bt-uomure' },
    h('div', { className: 'bt-members-head' },
      h('div', { className: 'bt-section-title' }, 'uomure'),
      owner ? h(Switch, {
        on,
        label: 'uomure protocol',
        disabled: readOnly || view === null,
        onChange: next => send('uomure-set', next ? { on: true, transport: view?.transport === 'f1' && room.uomure?.transport === 'f1' ? 'f1' : 'f2_1' } : { on: false }).catch(() => {}),
      }) : null),
    error ? h('div', { className: 'bt-secret-error', role: 'alert' }, error) : null,
    on && STATUS_TEXT[view.status] ? h('div', { className: 'bt-kv', role: 'status' }, h('span', null, STATUS_TEXT[view.status])) : null,
    on && view.status === 'live' && view.headline ? h('div', { className: 'bt-kv' }, h('span', null, view.headline)) : null,
    lines.map(line => h('div', { key: line, className: 'bt-kv' }, h('span', null, line))),
    on && view.dropped > 0 ? h('div', { className: 'bt-kv' }, h('span', null, `Dropped ${view.dropped} ${view.dropped === 1 ? 'line' : 'lines'} claiming another sender.`)) : null,
    on ? view.bots.map(bot => [h('div', { key: bot.id, className: 'bt-kv', style: { alignItems: 'center', marginTop: 6 } },
      h(BotMark, { bot: roster?.byId?.[bot.id] ?? bot, size: 20 }),
      h('button', { type: 'button', style: NAME, 'aria-expanded': lensOf === bot.id, title: `What ${bot.name} read`, onClick: () => setLensOf(lensOf === bot.id ? null : bot.id) }, bot.name),
      owner ? h(SavedInput, { value: bot.role, label: `${bot.name}'s role`, placeholder: 'No role', style: ROLE_WIDTH, disabled: readOnly, onSave: role => send('uomure-limits', { botId: bot.id, role }) }) : h('span', null, bot.role),
      owner ? h(SavedInput, {
        value: bot.limit === 0 ? '' : String(bot.limit), type: 'number', label: `${bot.name}'s limit in ${view.unit}`, placeholder: 'Always ask', style: LIMIT_WIDTH, disabled: readOnly,
        onSave: limit => send('uomure-limits', { botId: bot.id, limit: limit === '' ? 0 : Number(limit) }),
      }) : null),
    lensOf === bot.id ? h(Lens, { key: `lens-${bot.id}`, lens: bot.lens }) : null]) : null,
    on && owner ? h('div', { className: 'bt-kv', style: { alignItems: 'center', marginTop: 6 } },
      h('span', null, 'Transport'),
      h('select', {
        className: 'bt-input',
        'aria-label': 'uomure transport',
        value: view.transport ?? 'f1',
        disabled: readOnly,
        style: { width: 140, flex: 'none', minWidth: 0 },
        onChange: event => send('uomure-transport', { transport: event.target.value }).catch(() => {}),
      },
      h('option', { value: 'f2_1' }, 'Prior-Free F2.1'),
      h('option', { value: 'f1' }, 'Legacy F1'))) : null,
    on && owner ? h('div', { className: 'bt-kv', style: { alignItems: 'center', marginTop: 6 } },
      h('span', null, 'Limits in'),
      h(SavedInput, { value: view.unit, label: 'Limit unit', style: LIMIT_WIDTH, disabled: readOnly, onSave: unit => send('uomure-limits', { unit }) })) : null)
}
