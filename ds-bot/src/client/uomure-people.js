// Added for uomure: Settings → People, in the Host owner's window. Team mode on or off and
// the address teammates use; each person with their departments and limit, the channels
// they belong to, and their tokens. A new token is shown once, to copy; revoking it signs
// its sessions out at once. Each department is drawn as its creature, and a person's role is a
// word beside them. The copy is English until uomure's interface is localized (M5).
import { createElement as h, useCallback, useEffect, useState } from 'react'
import { call } from './api.js'
import { DepartmentMark } from './mark.js'
import { dateLocale } from './i18n.js'

const EMPTY_FORM = { name: '', title: '', departments: '', limit: '', admin: false }
const listOf = text => text.split(',').map(item => item.trim()).filter(Boolean)
const formOf = person => ({ name: person.name, title: person.title ?? '', departments: person.departments.join(', '), limit: String(person.limit), admin: person.admin })
const bodyOf = form => ({ name: form.name, title: form.title, departments: listOf(form.departments), limit: Number(form.limit), admin: form.admin })
const formReady = form => form.name.trim() !== '' && form.limit.trim() !== '' && Number.isFinite(Number(form.limit)) && Number(form.limit) >= 0

function when(ms) {
  if (!ms) return 'Never used'
  try {
    return `Used ${new Date(ms).toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
  } catch {
    return 'Used'
  }
}

function Copy({ text, label = 'Copy' }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }).catch(() => {})
  }
  return h('button', { type: 'button', className: 'bt-soft bt-soft-sm', onClick: copy }, copied ? 'Copied' : label)
}

function Field({ label, value, onChange, placeholder, type = 'text', wide = false }) {
  return h('label', { className: `bt-api-field${wide ? '' : ' bt-api-port'}` },
    h('span', null, label),
    h('input', { className: 'bt-input', type, value, placeholder, spellCheck: false, onChange: event => onChange(event.target.value) }))
}

function PersonForm({ form, setForm, onCancel, onSave, saveLabel, owner = false }) {
  const set = key => value => setForm({ ...form, [key]: value })
  return h('div', { className: 'bt-api-form' },
    h('div', { className: 'bt-api-bind-fields' },
      h(Field, { label: 'Name', value: form.name, onChange: set('name'), wide: true }),
      h(Field, { label: 'Title', value: form.title, onChange: set('title'), wide: true })),
    h('div', { className: 'bt-api-bind-fields' },
      h(Field, { label: 'Departments', value: form.departments, onChange: set('departments'), placeholder: 'Finance, Legal', wide: true }),
      h(Field, { label: 'Limit', value: form.limit, onChange: set('limit'), type: 'number' })),
    owner ? null : h('label', { className: 'bt-api-chip', style: { alignSelf: 'flex-start' } },
      h('input', { type: 'checkbox', checked: form.admin, onChange: event => setForm({ ...form, admin: event.target.checked }) }),
      h('span', null, 'Admin')),
    h('div', { className: 'bt-api-form-actions' },
      onCancel ? h('button', { type: 'button', className: 'bt-soft bt-soft-sm', onClick: onCancel }, 'Cancel') : null,
      h('button', { type: 'button', className: 'bt-primary bt-soft-sm', disabled: !formReady(form), onClick: onSave }, saveLabel)))
}

export function PeoplePage({ Section, Row }) {
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [minted, setMinted] = useState(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [address, setAddress] = useState(null)

  const run = useCallback(async (endpoint, payload) => {
    setError('')
    try {
      const next = await call(endpoint, payload)
      setView(next)
      return next
    } catch (failure) {
      setError(failure?.message ?? String(failure))
      return null
    }
  }, [])
  useEffect(() => { void run('uomure-team', {}) }, [run])
  if (view === null) return error ? h('div', { className: 'bt-connector-error', role: 'alert' }, error) : null

  const { team } = view
  const nameOf = id => view.people.find(person => person.id === id)?.name ?? ''
  const turnOn = () => void run('uomure-team-set', { on: true, owner: bodyOf(form) }).then(next => next && setForm(EMPTY_FORM))
  const add = () => void run('uomure-person-add', bodyOf(form)).then((next) => { if (next) { setAdding(false); setForm(EMPTY_FORM) } })
  const save = id => void run('uomure-person-edit', { id, ...bodyOf(form) }).then(next => next && setEditing(null))
  const mint = personId => void run('uomure-token-mint', { personId }).then(next => next && setMinted({ ...next.minted, name: nameOf(personId) }))
  const toggleChannel = (person, roomId) => {
    const mine = view.channels.filter(room => room.people.includes(person.id)).map(room => room.id)
    void run('uomure-person-channels', { personId: person.id, roomIds: mine.includes(roomId) ? mine.filter(id => id !== roomId) : [...mine, roomId] })
  }

  if (!team.on) {
    return h('div', { className: 'bt-api' },
      h(Section, { title: 'Team' },
        h(Row, { label: 'Share this Host with your team', hint: 'Teammates join from their own uomure app with a personal token. You are the first admin.' }),
        h(PersonForm, { form, setForm, onSave: turnOn, saveLabel: 'Turn on', owner: true })),
      error ? h('div', { className: 'bt-connector-error', role: 'alert' }, error) : null)
  }

  const shownAddress = address ?? team.authority ?? ''
  return h('div', { className: 'bt-api' },
    h(Section, {
      title: 'Team',
      action: h('button', { type: 'button', className: 'bt-soft bt-soft-sm', onClick: () => void run('uomure-team-set', { on: false }) }, 'Turn off'),
    },
    h('div', { className: 'bt-set-row bt-api-bind' },
      h('div', { className: 'bt-api-bind-fields' },
        h(Field, { label: 'Team address', value: shownAddress, onChange: setAddress, placeholder: `127.0.0.1:${team.port ?? 17841}`, wide: true })),
      h('button', {
        type: 'button',
        className: 'bt-soft bt-soft-sm',
        disabled: address === null || address === (team.authority ?? ''),
        onClick: () => void run('uomure-team-set', { authority: address }).then(next => next && setAddress(null)),
      }, 'Save')),
    team.status === 'running'
      ? h('div', { className: 'bt-api-endpoints' }, h('div', { className: 'bt-api-endpoint-row' }, h('code', null, team.url), h(Copy, { text: team.url })))
      : h(Row, { label: team.error ?? 'The Gateway is not running', className: 'bt-phone-warn' })),

    error ? h('div', { className: 'bt-connector-error', role: 'alert' }, error) : null,

    minted
      ? h('div', { className: 'bt-api-reveal', role: 'status' },
        h('div', { className: 'bt-api-reveal-head' },
          h('strong', null, `Token for ${minted.name}`),
          h('button', { type: 'button', className: 'bt-soft bt-soft-sm', onClick: () => setMinted(null) }, 'Done')),
        h('p', { className: 'bt-set-hint' }, 'Copy it now. It is not shown again.'),
        h('div', { className: 'bt-api-reveal-code' }, h('code', null, minted.token), h(Copy, { text: minted.token })))
      : null,

    h(Section, {
      title: 'People',
      action: adding ? null : h('button', { type: 'button', className: 'bt-soft bt-soft-sm', onClick: () => { setAdding(true); setEditing(null); setForm(EMPTY_FORM) } }, 'Add person'),
    },
    adding ? h(PersonForm, { form, setForm, onCancel: () => setAdding(false), onSave: add, saveLabel: 'Add' }) : null,
    view.people.map((person) => {
      const tokens = view.tokens.filter(token => token.personId === person.id && !token.revokedAt)
      if (editing === person.id) return h(PersonForm, { key: person.id, form, setForm, onCancel: () => setEditing(null), onSave: () => save(person.id), saveLabel: 'Save', owner: person.hostOwner })
      return h('div', { key: person.id, className: 'bt-set-row bt-api-token-row', style: { flexWrap: 'wrap', opacity: person.disabled ? 0.55 : 1 } },
        h('div', { className: 'bt-set-copy' },
          h('div', { className: 'bt-api-token-title' },
            h('span', null, person.name),
            person.title ? h('span', { className: 'bt-set-hint' }, person.title) : null,
            person.disabled ? h('span', { className: 'bt-tag' }, 'Off') : null),
          h('span', { className: 'bt-set-hint bt-dept-line' }, [
            ...(person.departments.length === 0 ? ['No department'] : person.departments.map(name => h('span', { key: name, className: 'bt-dept' }, h(DepartmentMark, { name }), name))),
            person.admin ? (person.hostOwner ? 'Host owner' : 'Admin') : null,
            `Limit ${person.limit}`,
          ].filter(Boolean).flatMap((part, index) => (index === 0 ? [part] : [' · ', part])))),
        h('div', { className: 'bt-set-control bt-api-token-actions' },
          h('button', { type: 'button', className: 'bt-soft bt-soft-sm', onClick: () => { setEditing(person.id); setAdding(false); setForm(formOf(person)) } }, 'Edit'),
          person.hostOwner || person.disabled ? null : h('button', { type: 'button', className: 'bt-soft bt-soft-sm', onClick: () => mint(person.id) }, 'New token'),
          person.hostOwner ? null : h('button', {
            type: 'button',
            className: `bt-soft bt-soft-sm${person.disabled ? '' : ' bt-danger'}`,
            onClick: () => void run('uomure-person-edit', { id: person.id, disabled: !person.disabled }),
          }, person.disabled ? 'Turn on' : 'Turn off')),
        person.hostOwner || view.channels.length === 0 ? null : h('div', { className: 'bt-api-chip-grid', style: { flexBasis: '100%' } },
          view.channels.map(room => h('label', { key: room.id, className: 'bt-api-chip' },
            h('input', { type: 'checkbox', checked: room.people.includes(person.id), disabled: person.disabled, onChange: () => toggleChannel(person, room.id) }),
            h('span', null, room.name)))),
        tokens.map(token => h('div', { key: token.id, className: 'bt-api-endpoint-row', style: { flexBasis: '100%' } },
          h('code', { className: 'bt-tag' }, `uom_${token.id}_…`),
          h('span', { className: 'bt-set-hint', style: { marginRight: 'auto' } }, when(token.lastUsedAt)),
          h('button', { type: 'button', className: 'bt-soft bt-soft-sm bt-danger', onClick: () => void run('uomure-token-revoke', { id: token.id }) }, 'Revoke'))))
    })))
}
