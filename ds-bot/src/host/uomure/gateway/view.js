// Added for uomure: the team as a signed-in person sees it. DS Bot's `state` is the Host
// owner's whole team (every Bot's settings, private chats, keys' names, prefs); a person
// gets only the uomure channels they belong to and the Bots in them, and the fields the
// window needs to draw those. Fields are kept by name, so a field DS Bot adds later stays
// with the owner until it is listed here.
const BOT_FIELDS = ['id', 'name', 'role', 'color', 'avatar', 'look', 'shape', 'title', 'kind', 'main', 'status', 'busy', 'working', 'waiting', 'blocked']
const ROOM_FIELDS = ['id', 'name', 'members', 'admin', 'mode', 'protocol', 'avatar', 'color', 'sessionId', 'ownParts', 'lastAt', 'preview', 'createdAt', 'goal']
// Top-level fields of `state` a person's window reads, besides bots and rooms.
const KEPT = ['revision', 'unchanged', 'liveKey', 'colors', 'modelsKey', 'imageLimits']
// Collections the window expects to find, given empty.
const EMPTY = {
  mainBotIds: [], agents: [], sections: [], privateArchives: [], exchangeTurns: {}, questions: {}, views: {}, closedCards: {},
  btwCards: {}, sideChats: {}, secrets: [], secretRequests: {}, connectorRequests: {}, mailRequests: {}, models: [], capabilities: [],
}

import { isPlaced } from '../audience.js'

const pick = (value, fields) => Object.fromEntries(fields.filter(key => value[key] !== undefined).map(key => [key, value[key]]))

// Whether someone in these departments may read a line sent to `scope` (none: everyone).
export const canRead = (departments, scope) => scope.length === 0 || scope.some(role => departments.includes(role))
const readable = (person, scope) => canRead(person.departments, scope)
const only = (entries, keep) => Object.fromEntries(Object.entries(entries ?? {}).filter(keep))
// The departments that have had a department-only line in the room and the person is not
// in. A member's line the Host could not place in a thread (audience.js) may repeat
// anything its Bot read, so once this is not empty such a line, and the goal the admin
// member writes, do not reach the person.
export const sealedFrom = (room, person) => (room.uomure?.privateDepartments ?? []).filter(role => !person.departments.includes(role))

// A uomure channel's settings as the person sees them: their own department selector; the
// lock and the sender only on messages they can read; commits only of threads they can
// read; nothing of other people's selectors or of the threads' departments. The channel's
// preview is its latest line, or "Finance only" when that is a line they cannot read. While
// members may have read a department they are not in, its goal, which a member writes, is
// left out too.
function roomOf(room, person, last) {
  const { audience: _a, audiences, sentTo, sentBy, threads: _t, thread: _c, privateDepartments: _p, privateFrom: _f, commits, ...uomure } = room.uomure ?? {}
  const sealed = sealedFrom(room, person)
  const seen = only(sentTo, ([, scope]) => readable(person, scope))
  const shown = room.uomure === undefined ? {} : {
    uomure: {
      ...uomure,
      audience: audiences?.[person.id] ?? [],
      sentTo: seen,
      sentBy: only(sentBy, ([key]) => sentTo?.[key] === undefined || seen[key] !== undefined),
      ...(commits === undefined ? {} : { commits: commits.filter(record => typeof record.threadId === 'string' && readable(person, record.scope ?? [])) }),
    },
  }
  const scope = Array.isArray(last?.scope) ? last.scope : []
  const hidden = !readable(person, scope) ? scope : last === undefined || isPlaced(last) ? [] : sealed
  const preview = room.preview === undefined || hidden.length === 0 ? {} : { preview: `${hidden.join(' and ')} only` }
  const fields = pick(room, ROOM_FIELDS)
  const { goal: _g, ...ungoaled } = fields
  return { ...(sealed.length > 0 ? ungoaled : fields), ...preview, ...shown }
}

// `value` is what DS Bot's `state` endpoint answered; `rooms` the ids of the person's
// channels; `lastLine(id)` a channel's latest line.
export function personState(value, { rooms, person, lastLine = () => undefined }) {
  if (value === null || typeof value !== 'object') return value
  const own = (value.rooms ?? []).filter(room => rooms.has(room.id))
  const bots = new Set(own.flatMap(room => room.members ?? []))
  return {
    ...EMPTY,
    ...pick(value, KEPT),
    ...(value.unchanged === true ? {} : {
      // The window draws these Bots in the channels; their own chats are not the person's, so
      // the sidebar does not list them.
      bots: (value.bots ?? []).filter(bot => bots.has(bot.id)).map(bot => ({ ...pick(bot, BOT_FIELDS), hidden: true })),
      rooms: own.map(room => roomOf(room, person, lastLine(room.id))),
      mainBotId: null,
      prefs: {},
    }),
    uomurePerson: { id: person.id, name: person.name, title: person.title, departments: person.departments, limit: person.limit },
  }
}

// Which live-feed events reach a person. `revision` and `live` only say "ask again"; the
// rest name a Session or channel, which must be one of theirs, and a member's live text
// must answer a thread the person can read (`streams`). A Bot's own chat entries
// (`message`) and notices for the owner's phone never do.
export function feedEvent(event, data, { roomOfSession, rooms }, streams = () => false) {
  if (event === 'hello' || event === 'revision' || event === 'live') return true
  if (event === 'room') return rooms.has(data?.roomId)
  if (event === 'stream') return roomOfSession(data?.sessionId) !== undefined && streams(data)
  return false
}
