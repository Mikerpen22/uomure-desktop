// Added for uomure (M4b): what a person sees of their channels through the Gateway. A
// person's message, a member's line or a round's row sent to departments the person is not
// in becomes a structural row, `{ kind: 'hidden', scope }`, which the window draws as a grey
// "Finance only" row with a lock: no text, no author, no mentions. Anything whose
// departments cannot be established is left out, never shown. The Host owner's own window
// does not come through the Gateway and sees everything: the owner is the team's admin.
import { scopeOfLine } from './context.js'
import { canRead, personState } from './gateway/view.js'

export { canRead }

const LINE_ID = /^line:(\d+)$/
const POST_ID = /^post:(.+)$/
const isChat = line => line?.kind === undefined && typeof line?.text === 'string'

// A room's recorded lines by seq, by message id and by a Bot post's exchange id.
function indexLines(lines) {
  const bySeq = new Map()
  const byMessage = new Map()
  const byExchange = new Map()
  for (const line of lines) {
    if (Number.isInteger(line.seq)) bySeq.set(line.seq, line)
    if (typeof line.messageId === 'string') byMessage.set(line.messageId, line)
    if (typeof line.exchangeId === 'string') byExchange.set(line.exchangeId, line)
  }
  return { bySeq, byMessage, byExchange }
}

const hiddenOf = (item, scope) => ({
  ...(item.id === undefined ? {} : { id: item.id }),
  ...(item.sessionId === undefined ? {} : { sessionId: item.sessionId }),
  kind: 'hidden',
  scope,
  time: item.time ?? null,
})
// A round's event (done, failed, a reminder) keeps its shape and loses its words and the
// files its work changed: which thread it belongs to is not known.
const structural = ({ text: _text, changes: _changes, ...event }) => event

/**
 * @param {object} options
 * @param {object} options.rt the Host runtime
 * @param {(room: object, messageId: string) => string[] | undefined} options.pendingScope a
 *   person's message that reached the room but is not logged yet: its departments
 * @param {(room: object, botId: string) => string[] | undefined} options.memberScope the
 *   departments of the thread a member is answering now
 */
export function createSight({ rt, pendingScope, memberScope }) {
  async function linesOf(room) {
    await rt.backfillGroupLog?.(room.id, 0).catch(() => {})
    return indexLines(await rt.groupLinesAfter?.(room.id, 0) ?? [])
  }

  // The departments of a room-chat item or a round's row, or undefined when they are unknown.
  function scopeOfItem(room, item, lines) {
    const id = typeof item.messageId === 'string' ? item.messageId : undefined
    const seq = Number.isInteger(item.roomSeq) ? item.roomSeq : Number(LINE_ID.exec(id ?? '')?.[1])
    if (Number.isInteger(seq) && lines.bySeq.has(seq)) return scopeOfLine(lines.bySeq.get(seq))
    const post = POST_ID.exec(id ?? '')?.[1]
    if (post !== undefined) return lines.byExchange.has(post) ? scopeOfLine(lines.byExchange.get(post)) : undefined
    if (id !== undefined && lines.byMessage.has(id)) return scopeOfLine(lines.byMessage.get(id))
    return id === undefined ? undefined : pendingScope(room, id)
  }

  // An item or row as the person sees it: itself, a hidden row, or nothing.
  function shown(room, item, person, lines) {
    if (item === null || typeof item !== 'object') return undefined
    // A round's event, a reminder or a lookup: who and when, never what.
    const chat = item.kind === undefined || item.kind === 'user' || item.kind === 'bot' || item.kind === 'post'
    if (!chat) return item.kind === 'hidden' ? undefined : structural(item)
    const scope = scopeOfItem(room, item, lines)
    if (scope === undefined) return undefined
    return canRead(person.departments, scope) ? item : hiddenOf(item, scope)
  }
  const shownAll = (room, list, person, lines) => (Array.isArray(list) ? list.map(item => shown(room, item, person, lines)).filter(Boolean) : [])

  const roomFor = (payload, area) => area.roomOf(payload?.roomId) ?? area.roomOf(payload?.sessionId)

  const SHAPES = {
    state: (value, { person, area }) => personState(value, {
      rooms: area.rooms,
      person,
      lastLine: id => (rt.roomOf(id)?.log ?? []).filter(isChat).at(-1),
    }),
    'room-chat': async (value, { person, room }) => {
      if (room === undefined || !Array.isArray(value?.items)) return value
      return { ...value, items: shownAll(room, value.items, person, await linesOf(room)) }
    },
    'group-rows': async (value, { person, room }) => {
      if (room === undefined || !Array.isArray(value?.rows)) return value
      return { ...value, rows: shownAll(room, value.rows, person, await linesOf(room)) }
    },
    'room-progress': async (value, { person, room }) => {
      if (room === undefined || !Array.isArray(value)) return value
      const lines = await linesOf(room)
      return value.map(entry => ({ ...entry, replies: shownAll(room, entry.replies, person, lines) }))
    },
    // A message's @mentions only for a message the person can read.
    'session-mentions': async (value, { person, room, payload }) => {
      if (room === undefined || value === null || typeof value !== 'object') return {}
      const { bySeq } = await linesOf(room)
      const readable = new Set([...bySeq.values()]
        .filter(line => isChat(line) && line.botId === undefined && (line.eventSession ?? room.id) === payload.sessionId && canRead(person.departments, scopeOfLine(line)))
        .map(line => line.eventSeq))
      return Object.fromEntries(Object.entries(value).filter(([seq]) => readable.has(Number(seq))))
    },
    // Shaped for the person by the endpoint itself, or holding nothing of anyone's.
    'uomure-room': value => value,
    'uomure-audience': value => value,
    send: value => value,
    avatar: value => value,
  }

  // `value` is what DS Bot answered `endpoint`; the person sees this of it.
  async function shape(endpoint, payload, value, { person, area }) {
    const shaper = Object.hasOwn(SHAPES, endpoint) ? SHAPES[endpoint] : undefined
    if (shaper === undefined) throw Object.assign(new Error(`No view of ${endpoint} for team members`), { code: 'uomure/unshaped' })
    return shaper(value, { person, area, payload, room: roomFor(payload, area) })
  }

  // A member's live text reaches a person only when they can read the thread it answers.
  function streams(data, person) {
    const owner = rt.groupOwners?.get(data?.sessionId)
    const room = rt.roomOf(owner?.roomId)
    if (room === undefined || owner.botId === undefined) return false
    const scope = memberScope(room, owner.botId)
    return scope !== undefined && canRead(person.departments, scope)
  }

  return { shape, streams, shaped: () => Object.keys(SHAPES) }
}
