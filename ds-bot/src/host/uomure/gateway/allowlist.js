// Added for uomure: what a signed-in person may ask the Host through the Gateway. Only the
// endpoints a person needs to read and post in the uomure channels they belong to; each
// names the channel it touches, which must be one of theirs. Everything else (providers,
// models, plugins, settings, files, terminal, memory, Bots, IM, phone, relay, private
// chats) is not listed, so the Gateway answers 403 before DS Bot sees the request.
//
// Each check gets the request body and the person's reach: `roomOf(id)` resolves a channel
// id or one of its own Session parts to a channel the person belongs to (never a member
// Bot's Session), `seesBot(id)` says whether a Bot is in one of those channels, and
// `departments` are the person's. It returns the channel, true when no channel is named,
// or undefined to refuse.
//
// A channel's raw Session (`session-page`, `earlier`, the follow) carries every message
// whole, whatever its departments, so none of it is listed: the window reads a channel
// through `room-chat`, which sight.js shapes for the person.
const SESSION_ID = /^[\w-]{1,128}$/

const byRoomId = (body, { roomOf }) => roomOf(body?.roomId)
const bySessionId = (body, { roomOf }) => (typeof body?.sessionId === 'string' && SESSION_ID.test(body.sessionId) ? roomOf(body.sessionId) : undefined)

export const ALLOWED = {
  // The team as this person may see it (gateway/view.js shapes it).
  state: () => true,
  // A channel's messages, its rounds and who is answering.
  'room-chat': byRoomId,
  'room-progress': byRoomId,
  'group-rows': byRoomId,
  'uomure-room': byRoomId,
  // The person's stamp on a request routed to them; the Host refuses anyone else's.
  'uomure-stamp': byRoomId,
  // The person's own department selector: only departments they are in.
  'uomure-audience': (body, reach) => (Array.isArray(body?.departments) && body.departments.every(role => typeof role === 'string' && reach.departments.includes(role)) ? byRoomId(body, reach) : undefined),
  // The @mentions in a channel's messages, for the ones the person can read.
  'session-mentions': bySessionId,
  // Posting text in a channel; photos and files need the upload endpoints, which are not
  // listed, so a send that names any is refused.
  send: (body, reach) => ((body?.images?.length ?? 0) === 0 && (body?.files?.length ?? 0) === 0 ? bySessionId(body, reach) : undefined),
  // The picture of a Bot in one of the person's channels, or of the channel: never a chat.
  avatar: (body, reach) => (body?.botId === undefined ? byRoomId(body, reach) : reach.seesBot(String(body.botId)) || undefined),
}

export const allowedEndpoints = () => Object.keys(ALLOWED)

// The channel a request touches, true for none, or undefined when it is refused.
export function admit(endpoint, body, reach) {
  const check = Object.hasOwn(ALLOWED, endpoint) ? ALLOWED[endpoint] : undefined
  return check === undefined ? undefined : check(body, reach)
}
