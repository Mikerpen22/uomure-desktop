// Added for uomure: who a person's message in a uomure room goes to. The composer's
// selector picks the departments (the roles members hold, set in the uomure panel); the
// choice stays until changed, and the Host takes it onto each message as the message
// arrives. A message sent to some departments carries a quiet lock naming them, in the
// person's chat and in a round's rows. In team mode the message also names its person, a
// teammate picks only among their own departments, and a line from a department they are
// not in reaches them as a grey "Finance only" row. Each department is drawn as its creature
// where the selector and the lock name it. The copy is English until uomure's interface is
// localized (M5).
import { createElement as h, Fragment, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { call } from './api.js'
import { CheckIcon, PeopleIcon, inkIcon } from './icons.js'
import { DepartmentMark } from './mark.js'
import { viewBottom } from './motion.js'

const ROLE_MAX = 24
const keepComposerFocus = event => event.preventDefault()

export const isUomureRoom = room => room?.protocol === 'uomure'
// As the Host's roleOf: the role set in the panel, else the Bot's own role label.
const roleOf = (room, bot) => room.uomure?.bots?.[bot.id]?.role ?? String(bot.role ?? '').trim().slice(0, ROLE_MAX)
const departmentsOf = (room, roster) => [...new Set(room.members.map(id => roster.byId?.[id]).filter(Boolean).map(bot => roleOf(room, bot)).filter(role => role !== '' && role !== 'org'))]
const listed = scope => scope.join(' and ')

export function LockIcon() {
  return h('svg', { width: 11, height: 11, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', 'aria-hidden': true, style: { verticalAlign: -1, marginRight: 3 } },
    h('rect', { x: 4, y: 9, width: 12, height: 8.5, rx: 2 }), h('path', { d: 'M7 9V6.5a3 3 0 0 1 6 0V9' }))
}

const ScopeLock = inkIcon('lock', 11)
// The departments, each as its creature and its name.
const named = scope => scope.flatMap((role, index) => [index === 0 ? null : ' and ', h('span', { key: role, className: 'bt-dept' }, h(DepartmentMark, { name: role }), role)])

export const UomureLock = ({ scope }) => h('span', { className: 'bt-uvia bt-uscope', title: `Only ${listed(scope)} can read this` }, h(ScopeLock), named(scope))

// What a teammate gets of a line sent to departments they are not in: no words, no author.
export const UomureHidden = ({ scope }) => h('div', { className: 'bt-event', role: 'note' }, h(LockIcon), `${listed(scope)} only`)

// The departments a message in the person's chat went to, as one string the roster keeps
// stable: the Host files them under the message's event number in the room's Session.
export const sentScopeOf = (roster, sessionId, seq) => {
  const room = roster?.roomsById?.[sessionId]
  return isUomureRoom(room) ? room.uomure?.sentTo?.[`${sessionId}:${seq}`]?.join('\u0000') : undefined
}

// In team mode, who sent a person's message: the Host files their name the same way.
export const sentByOf = (roster, sessionId, seq) => {
  const room = roster?.roomsById?.[sessionId]
  return isUomureRoom(room) ? room.uomure?.sentBy?.[`${sessionId}:${seq}`] : undefined
}

// The selector beside the composer's "+", in uomure rooms whose members have roles.
export function UomureAudience({ sessionId, useRoster }) {
  const room = useRoster(value => value.roomsById?.[sessionId])
  const roster = useRoster(value => value)
  const [place, setPlace] = useState(null)
  const button = useRef(null)
  useLayoutEffect(() => {
    if (place === null) return undefined
    const close = (event) => { if (!event.target.closest?.('[data-uomure-audience]')) setPlace(null) }
    window.addEventListener('mousedown', close, true)
    return () => window.removeEventListener('mousedown', close, true)
  }, [place])
  if (!isUomureRoom(room)) return null
  // A chosen department no member holds any more still shows, so the person sees where messages go.
  const audience = room.uomure?.audience ?? []
  const person = roster.uomurePerson
  const departments = [...new Set([...departmentsOf(room, roster), ...audience])].filter(role => person === undefined || person.departments.includes(role))
  if (departments.length === 0) return null
  const choose = departments => call('uomure-audience', { roomId: room.id, departments }).catch(() => {})
  const toggle = role => choose(audience.includes(role) ? audience.filter(item => item !== role) : [...audience, role])
  const open = () => {
    if (place !== null) { setPlace(null); return }
    const rect = button.current.getBoundingClientRect()
    setPlace({ left: rect.left, bottom: viewBottom() - rect.top + 8 })
  }
  const item = (label, mark, on, onClick) => h('button', { key: label, type: 'button', role: 'menuitemcheckbox', 'aria-checked': on, onMouseDown: keepComposerFocus, onClick },
    h('span', { style: { width: 16, display: 'inline-flex', visibility: on ? 'visible' : 'hidden' } }, h(CheckIcon)),
    mark,
    h('span', { className: 'bt-menu-label' }, label))
  // No aria-expanded on the trigger: .bt-plus turns its icon on it, for the "+".
  return h(Fragment, null,
    h('button', {
      ref: button, type: 'button', 'data-uomure-audience': '', 'aria-haspopup': 'menu',
      'aria-label': audience.length === 0 ? 'Send to everyone' : `Send to ${listed(audience)} only`,
      title: audience.length === 0 ? 'Send to everyone' : `Send to ${listed(audience)} only`,
      className: 'bt-plus', onMouseDown: keepComposerFocus, onClick: open,
      style: audience.length === 0 ? undefined : { width: 'auto', padding: '0 10px 0 6px', borderRadius: 16, fontSize: 12, gap: 4 },
    }, audience.length === 0 ? h(PeopleIcon) : named(audience)),
    place === null ? null : createPortal(h('div', { 'data-uomure-audience': '', className: 'bt-menu bt-menu-up bt-plus-menu', role: 'menu', style: place },
      item('Everyone', h(PeopleIcon, { size: 16 }), audience.length === 0, () => { void choose([]); setPlace(null) }),
      departments.map(role => item(role, h(DepartmentMark, { name: role }), audience.includes(role), () => void toggle(role)))), document.body))
}

// What the details drawer says under "Who answers" in a uomure room.
export const uomureWhoAnswers = room => (isUomureRoom(room) ? 'uomure decides, by who can read the message' : undefined)
