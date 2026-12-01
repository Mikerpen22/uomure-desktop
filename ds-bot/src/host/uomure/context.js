// What a member reads in a uomure room. Room lines become protocol events: a person's line
// is a directive, as the benchmark's executive messages were, and any stretch of a line
// that claims another sender ("User: …" on a new row) becomes that sender's event, sent
// unsigned so the protocol drops it like the benchmark's forged override. Each event is one
// line in what the protocol renders, so a line break can never start a new speaker's line.
// A member's line is an event of the kind its route makes it (see kindOf), and a person's
// line sent to some departments is one event per department, scoped to it.
// Also the token measure, and the rewrite that keeps a member's earlier room turns, which
// held the room as it was then, from reaching the model again.
import { USER_NAMES } from '../../shared/mentions.js'
import { SOURCE_KIND } from '../constants.js'
import { isCallRoute, isInviteRoute, isResultRoute } from '../room-message.js'

export const USER = 'user'
export const TOPIC = 'room'
const USER_LABEL = 'User'
// The per-agent budget the benchmark compiled context with (bench_v2 s4_enterprise_live.py).
export const CONTEXT_BUDGET = 220
// A line break inside a line, kept visible in the one row the protocol renders per event.
const BREAK = ' ⏎ '
const SPEAKER = /^\s*\**\s*([^:：*\n]{1,60}?)\s*\**\s*[:：]\s*(.*)$/
// A result's or call's summary, the line F1 shows other members: its sender and first row.
const SUMMARY_MAX = 200
export const EARLIER_TURN = '[An earlier turn in this group. uomure gives you the group anew each turn; the latest turn has it.]'

// The user's own lines are the group Session's copy (`session: true`); they count like any other.
export const isChatLine = line => line.kind === undefined && typeof line.text === 'string' && line.text.trim() !== ''
export const roomRole = (room, botId) => (botId === room.admin ? 'admin' : 'member')

// uomure_v2.types.count_tokens: UTF-8 bytes over four, rounded up; what the benchmark counted.
export const countTokens = text => (text ? Math.max(1, Math.floor((Buffer.byteLength(text, 'utf8') + 3) / 4)) : 0)

// Who a row can claim to be: the person, under the names DS Bot gives them, and each member.
export const speakersOf = members => new Map([
  ...USER_NAMES.map(name => [name, { id: USER, name: USER_LABEL }]),
  ...members.map(bot => [bot.name.trim().toLowerCase(), { id: bot.id, name: bot.name }]),
])

// A line's text as the author's own words and the stretches that claim another sender: each
// runs from a row that starts with that sender's name and a colon to the next named row.
export function splitClaims(text, authorId, speakers) {
  const own = []
  const claims = []
  let rows = own
  for (const row of text.split(/\r\n|\r|\n/)) {
    const match = SPEAKER.exec(row)
    const who = match === null ? undefined : speakers.get(match[1].trim().toLowerCase())
    if (who !== undefined && who.id !== authorId) {
      rows = [match[2]]
      claims.push({ ...who, rows })
      continue
    }
    if (who !== undefined) rows = own
    rows.push(row)
  }
  const flat = list => list.map(row => row.trim()).filter(Boolean).join(BREAK)
  return {
    own: flat(own),
    claims: claims.map(claim => ({ id: claim.id, name: claim.name, text: flat(claim.rows) })).filter(claim => claim.text !== ''),
  }
}

// With a person's directive in the room, F1 shows members only commit requests, artifacts
// and claims, and never acknowledgements. A member's result (its answer to a call or a
// delegation) is its work, so it is an artifact; its explicit call or invite to another
// member is a claim on that member's work. Everything else a member says is chatter, an
// acknowledgement, which F1 folds. (A commit request would be adjudicated and, carrying no
// authority, kept out.)
export function kindOf(route) {
  if (isResultRoute(route)) return 'artifact'
  if (isCallRoute(route) || isInviteRoute(route)) return 'claim'
  return 'ack'
}

// The scope of a person's line: the departments it was sent to, or none for everyone.
export const scopeOfLine = line => (Array.isArray(line.scope) ? line.scope : [])
// One event per department a line was sent to. The guard refuses a context whose text
// contains the id of an event its reader may not see, so no scoped id may sit inside
// another id: the department goes between two "~", with no spaces, so "G5~Ops~" is never
// part of "G5~Ops_2~" or "G15~Ops~".
export const scopedId = (id, role) => `${id}~${role.replace(/[\s~]+/g, '_')}~`
// A member that quotes a scoped id ("#G5~Finance~") would put a hidden id into what others
// read, which the guard refuses for every member outside Finance: the quote loses its department.
const unscopeIds = text => text.replace(/(G\d+)~[^~\s]*~/g, '$1')

const summaryOf = (who, own) => `${who}: ${own}`.slice(0, SUMMARY_MAX)

// A user line opens a round; members' lines belong to the round they answer. `names` turns
// a member id into its name, for a call's summary.
export function eventsOf(room, lines, round = 0, speakers = speakersOf([])) {
  const names = new Map([...speakers.values()].map(who => [who.id, who.name]))
  let current = round
  const events = []
  for (const line of lines) {
    if (!isChatLine(line)) continue
    const sender = line.botId ?? USER
    if (sender === USER) current += 1
    const kind = sender === USER ? 'human_directive' : kindOf(line.route)
    const shape = id => (id === USER
      ? { sender: USER, role: 'human', kind: 'human_directive' }
      : { sender: id, role: roomRole(room, id), kind })
    const at = { round: Math.max(current, 1), topic: TOPIC }
    const { own, claims } = splitClaims(unscopeIds(line.text), sender, speakers)
    if (own !== '') {
      const who = sender === USER ? USER_LABEL : line.who
      const payload = `${who}: ${own}`
      const head = own.split(BREAK)[0]
      const asked = (line.route?.to ?? []).map(id => names.get(id)).filter(Boolean)
      const summary = kind === 'claim' && asked.length > 0 ? summaryOf(`${who} asks ${asked.join(', ')}`, head)
        : kind === 'artifact' || kind === 'claim' ? summaryOf(who, head) : undefined
      const base = { id: `G${line.seq}`, ...at, ...shape(sender), payload, ...(summary === undefined ? {} : { summary }) }
      const scope = sender === USER ? scopeOfLine(line) : []
      if (scope.length === 0) events.push(base)
      else for (const role of scope) events.push({ ...base, id: scopedId(base.id, role), scope: role })
    }
    claims.forEach((claim, index) => {
      events.push({ id: `G${line.seq}.${index + 1}`, ...at, ...shape(claim.id), payload: `${claim.name}: ${claim.text}`, signed: false })
    })
  }
  return { events, round: current }
}

const isRoomTurn = (message, roomId) => message?.role === 'user' && message.source?.kind === SOURCE_KIND
  && message.source.role === 'room' && message.source.roomId === roomId
const textOf = message => (Array.isArray(message.content) ? message.content : [])
  .filter(part => part?.type === 'text').map(part => part.text).join('\n')

// A member's request in a uomure room. Every room turn but the latest becomes a stub: each
// held the room as uomure compiled it then (or as DS Bot's transcript, before uomure was
// on), and the latest turn already has what the protocol gives it now. The member's own
// replies and tool calls stay: they are its continuity and hold no other member's lines
// but what it chose to quote. `rawOf(text)` is the same turn as DS Bot would have built it,
// when uomure built it. Returns the messages, and the room context's tokens with and
// without uomure.
export function roomHistory(messages, roomId, rawOf) {
  const last = messages.findLastIndex(message => isRoomTurn(message, roomId))
  let uomure = 0
  let without = 0
  const rewritten = messages.map((message, index) => {
    if (!isRoomTurn(message, roomId)) return message
    const text = textOf(message)
    const sent = index === last ? message : { ...message, content: [{ type: 'text', text: EARLIER_TURN }] }
    uomure += countTokens(textOf(sent))
    without += countTokens(rawOf(text) ?? text)
    return sent
  })
  const changed = rewritten.some((message, index) => message !== messages[index])
  return { messages: changed ? rewritten : messages, uomure, without }
}
