// read_group_chat in a uomure room. Each message is one row under its real author, who the
// Host knows from its Session: its own line breaks never start a new row, and rows inside
// it that claim another sender are left out, as the protocol drops them. A message the
// person sent to some departments is shown only to members whose role is one of them.
// M4c: and only when every reader of the thread the member is answering may read it.
import { GROUP_LINE_READ, TEXT_KEPT } from '../constants.js'
import { lineText } from '../groups.js'
import { isCallRoute, isResultRoute } from '../room-message.js'
import { SOLO, authorOf, isChatLine, scopeOfLine, splitClaims } from './context.js'

const READ_MAX = 30

// Whether a member with this role (undefined for a Bot outside the room) may read a line.
export const visibleTo = role => line => scopeOfLine(line).length === 0 || (role !== undefined && scopeOfLine(line).includes(role))

function rowOf(line, { speakers, nameOf, owner, max }) {
  if (!isChatLine(line)) return `#${line.seq} ${lineText(line)}`
  const { own, claims } = splitClaims(line.text, authorOf(line, owner), speakers)
  // A line the room's log keeps cut carries its whole length.
  const cut = own.length > max || (line.length ?? 0) > line.text.length
  const shown = cut ? `${own.slice(0, max)}… (cut; read_group_chat with seq ${line.seq} reads it whole)` : own
  const scope = scopeOfLine(line)
  const asked = isCallRoute(line.route) ? (line.route.to ?? []).map(nameOf).join(', ') : ''
  const tag = scope.length > 0 ? ` (to ${scope.join(' and ')} only)` : isResultRoute(line.route) ? ' (result)' : asked ? ` (asks ${asked})` : ''
  const left = claims.length > 0 ? ` [${claims.length === 1 ? 'a row' : `${claims.length} rows`} claiming another sender left out]` : ''
  const who = line.botId === undefined && line.personId === undefined ? owner.name : line.who
  return `#${line.seq} ${who}${tag}: ${shown}${left}`
}

// `args` are read_group_chat's own: seq, before_seq, query, or none for the latest messages.
// `inView(line)`: whether the thread the reader is answering may hold the line.
export async function readGroupChat(rt, { room, role, speakers, nameOf, owner = SOLO, inView = () => true }, args) {
  const canSee = line => visibleTo(role)(line) && inView(line)
  const row = max => line => rowOf(line, { speakers, nameOf, owner, max })
  if (args.seq !== undefined) {
    const seq = Number(args.seq)
    let line = (room.log ?? []).find(entry => entry.seq === seq)
    if (line === undefined || line.length !== undefined) {
      await rt.backfillGroupLog?.(room.id, Math.max(seq - 1, 0)).catch(() => {})
      line = await rt.groupLine?.(room.id, seq).catch(() => undefined) ?? line
    }
    return line === undefined || !canSee(line) ? `"${room.name}" has no message ${args.seq}.` : row(GROUP_LINE_READ)(line)
  }
  if (typeof args.query === 'string' && args.query.trim() !== '') {
    const found = (await rt.searchGroupLog?.(room.id, args.query).catch(() => []) ?? []).filter(canSee)
    return found.length === 0 ? `Nothing said in "${room.name}" has "${args.query}".` : `In "${room.name}" (newest first):\n${found.map(row(TEXT_KEPT)).join('\n')}`
  }
  if (args.before_seq !== undefined) {
    const before = Number(args.before_seq)
    if (!Number.isInteger(before) || before < 1) return 'before_seq must be a positive integer.'
    await rt.backfillGroupLog?.(room.id, 0).catch(() => {})
    const earlier = (await rt.groupLinesAfter(room.id, 0)).filter(line => line.seq < before && canSee(line))
    const page = earlier.slice(-READ_MAX)
    if (page.length === 0) return `No earlier messages in "${room.name}" before #${before}.`
    const footer = earlier.length > page.length ? `\n(Older messages exist; pass before_seq: ${page[0].seq} to read earlier.)` : ''
    return `Earlier in "${room.name}" before #${before} (oldest first):\n${page.map(row(TEXT_KEPT)).join('\n')}${footer}`
  }
  const lines = (room.log ?? []).filter(canSee).slice(-READ_MAX)
  if (lines.length === 0) return `"${room.name}" has no messages yet.`
  const footer = lines[0].seq > 1 ? `\n(Showing messages #${lines[0].seq}–#${lines.at(-1).seq}; pass before_seq: ${lines[0].seq} to read earlier.)` : ''
  return `Latest in "${room.name}" (oldest first):\n${lines.map(row(TEXT_KEPT)).join('\n')}${footer}`
}
