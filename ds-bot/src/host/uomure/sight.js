// Added for uomure (M4b): what a person sees of their channels through the Gateway. A
// person's message, a member's line or a round's row sent to departments the person is not
// in becomes a structural row, `{ kind: 'hidden', scope }`, which the window draws as a grey
// "Finance only" row with a lock: no text, no author, no mentions. A member Bot keeps what
// it read in its Session and can repeat it on any thread, so a member's line written after a
// department-only line is hidden the same way from anyone not in that department. Anything
// whose departments cannot be established is left out, never shown. The Host owner's own
// window does not come through the Gateway and sees everything: the owner is the team's admin.
import { scopeOfLine } from './context.js'
import { canRead, personState, sealedFrom } from './gateway/view.js'

export { canRead }

const LINE_ID = /^line:(\d+)$/
const POST_ID = /^post:(.+)$/
const isChat = line => line?.kind === undefined && typeof line?.text === 'string'

// A room's recorded lines by seq, by message id and by a Bot post's exchange id, and the
// departments that had a department-only line before each line.
function indexLines(lines) {
  const bySeq = new Map()
  const byMessage = new Map()
  const byExchange = new Map()
  const sealedAt = new Map()
  let earlier = []
  for (const line of [...lines].sort((a, b) => a.seq - b.seq)) {
    if (Number.isInteger(line.seq)) {
      bySeq.set(line.seq, line)
      sealedAt.set(line.seq, earlier)
    }
    if (typeof line.messageId === 'string') byMessage.set(line.messageId, line)
    if (typeof line.exchangeId === 'string') byExchange.set(line.exchangeId, line)
    earlier = [...new Set([...earlier, ...scopeOfLine(line)])]
  }
  return { bySeq, byMessage, byExchange, sealedAt, sealedAll: earlier }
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
export function createSight({ rt, pendingScope, memberScope, ready = async () => {} }) {
  async function linesOf(room) {
    await rt.backfillGroupLog?.(room.id, 0).catch(() => {})
    return indexLines(await rt.groupLinesAfter?.(room.id, 0) ?? [])
  }

  // Who may read a room-chat item or a round's row: someone in any of `scope`, and, for a
  // member's line, in every department of `after`. Undefined when the line is unknown.
  function needOf(room, item, lines) {
    const id = typeof item.messageId === 'string' ? item.messageId : undefined
    const seq = Number.isInteger(item.roomSeq) ? item.roomSeq : Number(LINE_ID.exec(id ?? '')?.[1])
    const post = POST_ID.exec(id ?? '')?.[1]
    const line = Number.isInteger(seq) && lines.bySeq.has(seq) ? lines.bySeq.get(seq)
      : post !== undefined ? lines.byExchange.get(post)
        : id === undefined ? undefined : lines.byMessage.get(id)
    if (line !== undefined) return { scope: scopeOfLine(line), after: line.botId === undefined ? [] : lines.sealedAt.get(line.seq) ?? [] }
    const scope = post === undefined && id !== undefined ? pendingScope(room, id) : undefined
    return scope === undefined ? undefined : { scope, after: [] }
  }

  // An item or row as the person sees it: itself, a hidden row, or nothing.
  function shown(room, item, person, lines) {
    if (item === null || typeof item !== 'object') return undefined
    // A round's event, a reminder or a lookup: who and when, never what.
    const chat = item.kind === undefined || item.kind === 'user' || item.kind === 'bot' || item.kind === 'post'
    if (!chat) {
      if (item.kind === 'hidden') return undefined
      // A goal row names the goal and its next step, which the admin member writes.
      const sealed = lines.sealedAll.filter(role => !person.departments.includes(role))
      return item.kind === 'goal' && sealed.length > 0 ? hiddenOf(item, sealed) : structural(item)
    }
    const need = needOf(room, item, lines)
    if (need === undefined) return undefined
    if (!canRead(person.departments, need.scope)) return hiddenOf(item, need.scope)
    const sealed = need.after.filter(role => !person.departments.includes(role))
    return sealed.length === 0 ? item : hiddenOf(item, sealed)
  }
  const shownAll = (room, list, person, lines) => (Array.isArray(list) ? list.map(item => shown(room, item, person, lines)).filter(Boolean) : [])

  const roomFor = (payload, area) => area.roomOf(payload?.roomId) ?? area.roomOf(payload?.sessionId)
  const withPrivate = (room) => {
    const privateDepartments = rt.roomOf(room.id)?.uomure?.privateDepartments
    return privateDepartments === undefined ? room : { ...room, uomure: { ...room.uomure, privateDepartments } }
  }

  const SHAPES = {
    // DS Bot answered before the departments were worked out (`ready`): they are the room's own.
    state: (value, { person, area }) => personState(Array.isArray(value?.rooms) ? { ...value, rooms: value.rooms.map(withPrivate) } : value, {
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
    const room = roomFor(payload, area)
    await Promise.all((endpoint === 'state' ? [...area.rooms].map(id => rt.roomOf(id)) : [room]).filter(Boolean).map(ready))
    return shaper(value, { person, area, payload, room })
  }

  // A member's live text reaches a person only when they can read the thread it answers and
  // every department members may have read (known once the window has read the team).
  function streams(data, person) {
    const owner = rt.groupOwners?.get(data?.sessionId)
    const room = rt.roomOf(owner?.roomId)
    if (room === undefined || owner.botId === undefined) return false
    const scope = memberScope(room, owner.botId)
    return scope !== undefined && canRead(person.departments, scope) && sealedFrom(room, person).length === 0
  }

  return { shape, streams, shaped: () => Object.keys(SHAPES) }
}
