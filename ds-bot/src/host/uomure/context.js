// What a member reads in a uomure room. Room lines become protocol events: a person's line
// is a directive, as the benchmark's executive messages were, and any stretch of a line
// that claims another sender ("User: …" on a new row) becomes that sender's event, sent
// unsigned so the protocol drops it like the benchmark's forged override. Each event is one
// line in what the protocol renders, so a line break can never start a new speaker's line.
// A member's line is an event of the kind its route makes it (see kindOf), and a person's
// line sent to some departments is one event per department, scoped to it.
// In team mode each person is a sender of their own: their lines carry their `personId`,
// and their names are reserved like DS Bot's names for the user, so a member's row
// "Rin: …" is a forged line too. M4b: each thread is a topic of its own, so F1 pins the
// latest directive of up to three threads, and a reply carries its thread's departments,
// a member's as much as a person's.
// Also the token measure, and the rewrite that keeps a member's earlier room turns, which
// held the room as it was then, from reaching the model again.
import { USER_NAMES } from '../../shared/mentions.js'
import { SOURCE_KIND } from '../constants.js'
import { isCallRoute, isInviteRoute, isResultRoute } from '../room-message.js'
import { replyKind } from './reply-kind.js'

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

// The person DS Bot's "User" lines are: the single `user`, or in team mode the Host owner.
export const SOLO = { id: USER, name: USER_LABEL }
// A person's line in team mode whose sender is not known: never anyone's, so never signed.
export const UNKNOWN_PERSON = 'p_unknown'

// Who a row can claim to be: the owner, under the names DS Bot gives the user, each person
// of the team, and each member.
export const speakersOf = (members, { owner = SOLO, people = [] } = {}) => new Map([
  ...USER_NAMES.map(name => [name, { id: owner.id, name: owner.name, human: true }]),
  ...people.map(person => [person.name.trim().toLowerCase(), { id: person.id, name: person.name, human: true }]),
  ...members.map(bot => [bot.name.trim().toLowerCase(), { id: bot.id, name: bot.name }]),
])

// Who wrote a line: a member's id, a person's, or for a line without one, the owner.
export const authorOf = (line, owner = SOLO) => line.botId ?? line.personId ?? owner.id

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
// member is a claim on that member's work. M4c: anything else it says is substantive, and
// an artifact too (reply-kind.js says why), unless it is a bare acknowledgement, which F1
// drops. (A commit request would be adjudicated and, carrying no authority, kept out.)
export function kindOf(route, text) {
  if (isResultRoute(route)) return 'artifact'
  if (isCallRoute(route) || isInviteRoute(route)) return 'claim'
  return replyKind(text)
}

// The scope of a line: the departments it (or its thread) was sent to, or none for everyone.
export const scopeOfLine = line => (Array.isArray(line.scope) ? line.scope : [])
// A thread's topic; lines from before threads share the room's one topic.
export const topicOf = line => (typeof line.threadId === 'string' ? `t:${line.threadId}` : TOPIC)
// One event per department a line was sent to. The guard refuses a context whose text
// contains the id of an event its reader may not see, so no scoped id may sit inside
// another id: the department goes between two "~", with no spaces, so "G5~Ops~" is never
// part of "G5~Ops_2~" or "G15~Ops~".
export const scopedId = (id, role) => `${id}~${role.replace(/[\s~]+/g, '_')}~`
// A member that quotes a scoped id ("#G5~Finance~") would put a hidden id into what others
// read, which the guard refuses for every member outside Finance: the quote loses its department.
const unscopeIds = text => text.replace(/(G\d+(?:\.\d+)?)~[^~\s]*~/g, '$1')

const summaryOf = (who, own) => `${who}: ${own}`.slice(0, SUMMARY_MAX)
// An event of a line sent to some departments is one event per department.
const perDepartment = (event, scope) => (scope.length === 0 ? [event] : scope.map(role => ({ ...event, id: scopedId(event.id, role), scope: role })))

// A person's line opens a round; members' lines belong to the round they answer. `names`
// turns a member id into its name, for a call's summary. `owner` is who a person's line
// without a `personId` came from (a line from before team mode, or with it off).
export function eventsOf(room, lines, round = 0, speakers = speakersOf([]), owner = SOLO) {
  const names = new Map([...speakers.values()].map(who => [who.id, who.name]))
  const humans = new Set([owner.id, UNKNOWN_PERSON, ...[...speakers.values()].filter(who => who.human).map(who => who.id)])
  let current = round
  const events = []
  for (const line of lines) {
    if (!isChatLine(line)) continue
    const human = line.botId === undefined
    const sender = authorOf(line, owner)
    if (human) current += 1
    const { own, claims } = splitClaims(unscopeIds(line.text), sender, speakers)
    // A member's kind is read from its own words, not from rows that claim someone else.
    const kind = human ? 'human_directive' : kindOf(line.route, own)
    const shape = id => (humans.has(id)
      ? { sender: id, role: 'human', kind: 'human_directive' }
      : { sender: id, role: roomRole(room, id), kind })
    const at = { round: Math.max(current, 1), topic: topicOf(line) }
    const scope = scopeOfLine(line)
    if (own !== '') {
      const who = !human ? line.who : line.personId === undefined ? owner.name : line.who
      const payload = `${who}: ${own}`
      const head = own.split(BREAK)[0]
      const asked = (line.route?.to ?? []).map(id => names.get(id)).filter(Boolean)
      const summary = kind === 'claim' && asked.length > 0 ? summaryOf(`${who} asks ${asked.join(', ')}`, head)
        : kind === 'artifact' || kind === 'claim' ? summaryOf(who, head) : undefined
      const base = { id: `G${line.seq}`, ...at, ...shape(sender), payload, ...(summary === undefined ? {} : { summary }), ...(sender === UNKNOWN_PERSON ? { signed: false } : {}) }
      events.push(...perDepartment(base, scope))
    }
    claims.forEach((claim, index) => {
      events.push(...perDepartment({ id: `G${line.seq}.${index + 1}`, ...at, ...shape(claim.id), payload: `${claim.name}: ${claim.text}`, signed: false }, scope))
    })
  }
  return { events, round: current }
}

export const isRoomTurn = (message, roomId) => message?.role === 'user' && message.source?.kind === SOURCE_KIND
  && message.source.role === 'room' && message.source.roomId === roomId
export const textOf = message => (Array.isArray(message.content) ? message.content : [])
  .filter(part => part?.type === 'text').map(part => part.text).join('\n')

// A member's request in a uomure room. Every room turn but the latest becomes a stub: each
// held the room as uomure compiled it then (or as DS Bot's transcript, before uomure was
// on), and the latest turn already has what the protocol gives it now. The member's own
// replies and tool calls stay: they are its continuity and hold no other member's lines
// but what it chose to quote. `rawOf(text)` is the same turn as DS Bot would have built it,
// when uomure built it. Returns the messages, the room context's tokens with and without
// uomure, and the latest room turn's text.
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
  return { messages: changed ? rewritten : messages, uomure, without, ...(last >= 0 ? { latest: textOf(messages[last]) } : {}) }
}
