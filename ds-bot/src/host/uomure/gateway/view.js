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

const pick = (value, fields) => Object.fromEntries(fields.filter(key => value[key] !== undefined).map(key => [key, value[key]]))

// A uomure channel's settings without other people's choices: the department selector
// and the record of who each private message went to stay with the owner (M4b).
const roomOf = (room) => {
  const { audience: _a, sentTo: _s, ...uomure } = room.uomure ?? {}
  return { ...pick(room, ROOM_FIELDS), ...(room.uomure === undefined ? {} : { uomure }) }
}

// `value` is what DS Bot's `state` endpoint answered; `rooms` the ids of the person's channels.
export function personState(value, { rooms, person }) {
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
      rooms: own.map(roomOf),
      mainBotId: null,
      prefs: {},
    }),
    uomurePerson: { id: person.id, name: person.name, title: person.title, departments: person.departments, limit: person.limit },
  }
}

// Which live-feed events reach a person. `revision` and `live` only say "ask again"; the
// rest name a Session or channel, which must be one of theirs. A Bot's own chat entries
// (`message`) and notices for the owner's phone never do.
export function feedEvent(event, data, { roomOfSession, rooms }) {
  if (event === 'hello' || event === 'revision' || event === 'live') return true
  if (event === 'room') return rooms.has(data?.roomId)
  if (event === 'stream') return roomOfSession(data?.sessionId) !== undefined
  return false
}
