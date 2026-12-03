// Added for uomure: a group's uomure switch and, while it is on, the commit gate read like a
// departures board: how many requests were committed, wait for a person or were blocked, how
// much room context uomure saved, how many lines claiming another sender were dropped, then
// one row per request. Each member's row shows its creature, role and limit, and opens its
// lens: what it read on its latest turn, what was kept out of it, and how much room context
// its model received next to what DS Bot alone would have sent.
// A teammate reads the panel without the owner's switch, limits and unit, and a lens line
// from a department they are not in is only its departments.
// The panel's copy is English until uomure's interface is localized (M5).
import { createElement as h, useEffect, useState } from 'react'
import { call } from './api.js'
import { Switch } from './bot-settings.js'
import { BotMark } from './mark.js'
import { Segmented } from './motion.js'
import { LockIcon } from './uomure-audience.js'

const POLL_MS = 2000

const STATUS_TEXT = {
  paused: 'Paused: the uomure protocol is not running, so members wait and nothing is committed.',
  refused: 'Stopped: the protocol file does not match the version that was benchmarked.',
}

const CHEVRON = h('svg', { width: 12, height: 12, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'm4.5 2.5 3.5 3.5-3.5 3.5' }))
const METRICS = [['committed', 'Committed'], ['waiting', 'Waiting'], ['kept', 'Blocked']]

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const savedShare = ({ uomure, without }) => Math.round((1 - uomure / without) * 100)

function SavedBar({ uomure, without }) {
  return h('div', { className: 'bt-uo-bar', 'aria-hidden': true },
    h('span', { style: { width: `${Math.max(2, Math.min(100, (uomure / without) * 100))}%` } }))
}

// The room context every member's model got, added up, next to what it would have been.
function Saved({ bots }) {
  const live = bots.map(bot => bot.tokens).filter(tokens => tokens !== null && tokens.without > tokens.uomure)
  if (live.length === 0) return null
  const total = live.reduce((sum, tokens) => ({ uomure: sum.uomure + tokens.uomure, without: sum.without + tokens.without }), { uomure: 0, without: 0 })
  return h('div', { className: 'bt-uo-saved' },
    h('div', { className: 'bt-uo-line' },
      h('span', { className: 'bt-uo-big' }, `−${savedShare(total)}% context`),
      h('span', { className: 'bt-uo-num bt-uo-dim' }, `${total.uomure.toLocaleString('en-US')} / ${total.without.toLocaleString('en-US')} tok`)),
    h(SavedBar, total))
}

function Ledger({ rows }) {
  return h('div', { className: 'bt-uo-feed' }, rows.map(row => h('div', { key: row.id, className: 'bt-uo-entry', 'data-state': row.state },
    h('span', { className: 'bt-uo-dot', 'aria-hidden': true }),
    h('span', { className: 'bt-uo-what' },
      h('span', { className: 'bt-uo-line' },
        h('span', { className: 'bt-uo-who' }, row.bot),
        h('span', { className: 'bt-uo-summary', title: row.summary }, row.summary)),
      row.why ? h('span', { className: 'bt-uo-why' }, row.why) : null),
    row.amount ? h('span', { className: 'bt-uo-num bt-uo-amount' }, row.amount) : null)))
}

function Lens({ lens, tokens }) {
  if (lens === null) return h('div', { className: 'bt-uo-lens' }, h('span', { className: 'bt-uo-dim' }, 'No turn yet.'))
  const blocked = new Set(lens.blocked)
  return h('div', { className: 'bt-uo-lens' },
    tokens && tokens.without > 0 ? h('div', { className: 'bt-uo-saved' },
      h('div', { className: 'bt-uo-line' },
        h('span', { className: 'bt-uo-num bt-uo-strong' }, `${tokens.uomure.toLocaleString('en-US')} vs ${tokens.without.toLocaleString('en-US')} tokens`),
        tokens.without > tokens.uomure ? h('span', { className: 'bt-uo-num bt-uo-strong' }, `−${savedShare(tokens)}%`) : null),
      h(SavedBar, tokens)) : null,
    h('span', { className: 'bt-uo-num bt-uo-dim' }, `${plural(lens.lines, 'line')} · ${lens.used}/${lens.budget} budget`),
    lens.keptOut.length > 0 ? h('div', { className: 'bt-uo-group' },
      h('span', { className: 'bt-uo-label' }, 'Kept out'),
      lens.keptOut.map((line, index) => h('span', { key: `k${index}`, className: blocked.has(line) ? 'bt-uo-blocked' : 'bt-uo-dim' }, line))) : null,
    lens.read.length > 0 ? h('div', { className: 'bt-uo-group' },
      h('span', { className: 'bt-uo-label' }, 'Context read'),
      lens.read.map((line, index) => (typeof line === 'string'
        ? h('span', { key: `r${index}`, className: 'bt-uo-read' }, line)
        : h('span', { key: `r${index}`, className: 'bt-uo-dim' }, h(LockIcon), line.hidden)))) : null)
}

// A field that saves when it is left or Enter is pressed, and shows the saved value again
// when the Host refuses.
function SavedInput({ value, label, placeholder, type = 'text', className, disabled, onSave }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  const commit = () => { if (draft !== value) onSave(draft).catch(() => setDraft(value)) }
  return h('input', {
    className, type, value: draft, placeholder, 'aria-label': label, disabled,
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
  const ledger = view?.ledger ?? []
  const owner = roster?.uomurePerson === undefined
  const transport = view?.transport ?? 'f1'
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
    on && STATUS_TEXT[view.status] ? h('div', { className: 'bt-uo-dim', role: 'status' }, STATUS_TEXT[view.status]) : null,
    on ? h('div', { className: 'bt-uo-board', role: 'status' }, METRICS.map(([state, label]) => {
      const count = ledger.filter(row => row.state === state).length
      return h('div', { key: state, className: 'bt-uo-metric', 'data-state': count > 0 ? state : undefined },
        h('span', { className: 'bt-uo-num bt-uo-count' }, count),
        h('span', { className: 'bt-uo-dim' }, label))
    })) : null,
    on ? h(Saved, { bots: view.bots }) : null,
    on && view.dropped > 0 ? h('div', { className: 'bt-uo-alert', role: 'status' },
      h('span', { className: 'bt-uo-dot', 'aria-hidden': true }),
      `${plural(view.dropped, 'spoofed line')} blocked`) : null,
    on && ledger.length > 0 ? h(Ledger, { rows: ledger }) : null,
    on ? h('div', { className: 'bt-uo-team' }, view.bots.map((bot) => {
      const open = lensOf === bot.id
      return h('div', { key: bot.id, className: 'bt-uo-member' },
        h('div', { className: 'bt-uo-row' },
          h('button', { type: 'button', className: 'bt-uo-open', 'aria-expanded': open, title: `What ${bot.name} read`, onClick: () => setLensOf(open ? null : bot.id) },
            h(BotMark, { bot: roster?.byId?.[bot.id] ?? bot, size: 24 }),
            h('span', { className: 'bt-uo-name' }, bot.name),
            h('span', { className: 'bt-uo-chevron', 'aria-hidden': true }, CHEVRON)),
          owner ? h(SavedInput, { value: bot.role, className: 'bt-uo-field bt-uo-role', label: `${bot.name}'s role`, placeholder: 'No role', disabled: readOnly, onSave: role => send('uomure-limits', { botId: bot.id, role }) }) : h('span', { className: 'bt-uo-role bt-uo-dim' }, bot.role),
          owner ? h(SavedInput, {
            value: bot.limit === 0 ? '' : String(bot.limit), type: 'number', className: 'bt-uo-field bt-uo-limit', label: `${bot.name}'s limit in ${view.unit}`, placeholder: 'Ask', disabled: readOnly,
            onSave: limit => send('uomure-limits', { botId: bot.id, limit: limit === '' ? 0 : Number(limit) }),
          }) : null),
        open ? h(Lens, { lens: bot.lens, tokens: bot.tokens }) : null)
    })) : null,
    on && owner ? h('div', { className: 'bt-uo-setting' },
      h('span', { className: 'bt-uo-dim' }, 'Transport'),
      h(Segmented, { label: 'uomure transport', value: transport },
        [['f2_1', 'Prior-Free F2.1'], ['f1', 'Legacy F1']].map(([value, text]) => h('button', {
          key: value, type: 'button', 'aria-pressed': transport === value, disabled: readOnly,
          onClick: () => { if (transport !== value) send('uomure-transport', { transport: value }).catch(() => {}) },
        }, text)))) : null,
    on && owner ? h('div', { className: 'bt-uo-setting' },
      h('span', { className: 'bt-uo-dim' }, 'Limits in'),
      h(SavedInput, { value: view.unit, className: 'bt-uo-field bt-uo-limit', label: 'Limit unit', disabled: readOnly, onSave: unit => send('uomure-limits', { unit }) })) : null)
}
