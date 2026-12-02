// Added for uomure (M4b): threads as protocol topics. A person's new message in a uomure
// room starts a thread named after its line (`G<seq>`, topic `t:G<seq>`). A reply names its
// thread and takes exactly that thread's departments, so it can never widen them. A room
// answers one thread at a time: a person's message on another thread waits for the running
// round instead of joining it.
// M4c: a member's line goes to the thread of the turn that wrote it, named by the turn's
// exchange id, never to whichever thread the member was last asked about. The Host keeps
// each member's model requests and what each read (history.js): the line is placed only
// when every request since its turn began read what that thread's readers may all read.
import { covers, isPlaced } from './audience.js'

const THREAD = /^G\d{1,12}$/
// Threads whose departments are remembered, newest last: far more than run at once.
const THREADS_KEPT = 1024
// Replies whose thread is remembered from `send`, also after the message is logged, when who
// it wakes is decided: enough for every room's queue, so no flood of other replies pushes one
// out first.
const ASKED_KEPT = 4096
// Model requests remembered per member, and turns whose thread is remembered: a turn whose
// first request has gone from the list can no longer be placed, and its lines are sealed.
const REQUESTS_KEPT = 256
const TURNS_KEPT = 4096

const trim = (map, max) => { while (map.size > max) map.delete(map.keys().next().value) }

// A person's message in the room: from a person, never a Bot, a notice, a kickoff or a goal.
export const isPersonPost = post => post?.botId === undefined && typeof post?.messageId === 'string' && post.kickoff !== true && post.goal === undefined

export function createThreads({ settingsOf, isOn }) {
  // The thread a message replies to: by request id from `send`, then by message id.
  const asked = new Map()
  const replies = new Map()
  // Per room and member, its model requests: `{ n, exchange, scope }`, where `scope` is the
  // departments of the thread the request read for (null: not known). Per turn (exchange
  // id), its member, its thread and its first request.
  const requests = new Map()
  const turns = new Map()
  let counter = 0
  // The thread each running round answers, from its first member turn on.
  const rounds = new WeakMap()

  const threadsOf = room => settingsOf(room).threads ?? {}
  // The thread of the room's latest person's line: the one its running round answers.
  const current = room => settingsOf(room).thread
  const put = (room, fields) => { room.uomure = { ...settingsOf(room), ...fields } }

  // `send` named the thread a message replies to.
  const noteAsked = (requestId, threadId) => {
    if (typeof requestId !== 'string' || typeof threadId !== 'string' || !THREAD.test(threadId)) return
    asked.set(requestId, threadId)
    trim(asked, ASKED_KEPT)
  }
  // The message reached the room's Session under these ids.
  const noteMessage = (requestId, ids) => {
    const threadId = asked.get(requestId)
    if (threadId === undefined) return
    asked.delete(requestId)
    for (const id of ids) replies.set(id, threadId)
    trim(replies, ASKED_KEPT)
  }

  // Where a person's message goes: a reply to a thread its sender can read joins it with its
  // departments; anything else starts a thread of its own, with the departments chosen for it.
  function placeOf(room, messageId, chosen, reads) {
    const threadId = replies.get(messageId)
    const root = threadId === undefined ? undefined : threadsOf(room)[threadId]
    return root !== undefined && reads(root.scope) ? { threadId, scope: root.scope } : { scope: chosen }
  }

  // A person's line being logged as line `seq`: its thread and departments, and it becomes
  // the room's current thread.
  function placePerson(room, line, seq, chosen, reads) {
    const placed = placeOf(room, line.messageId, chosen, reads)
    const threadId = placed.threadId ?? `G${seq}`
    const kept = Object.entries(threadsOf(room)).filter(([id]) => id !== threadId).slice(-(THREADS_KEPT - 1))
    put(room, { thread: threadId, threads: Object.fromEntries([...kept, [threadId, { scope: placed.scope }]]) })
    return { threadId, scope: placed.scope }
  }

  // A model request of a member: the turn it answers and what it read (history.js).
  function noteRequest(room, botId, { exchange, threadId, scope }) {
    const key = `${room.id}:${botId}`
    counter += 1
    requests.set(key, [...(requests.get(key) ?? []), { n: counter, exchange, scope }].slice(-REQUESTS_KEPT))
    if (typeof exchange === 'string' && !turns.has(exchange)) {
      turns.set(exchange, { key, threadId, first: counter })
      trim(turns, TURNS_KEPT)
    }
  }

  // A member's line written by the turn `turn`: that turn's thread, when every request of the
  // member since the turn began read only what the thread's readers may all read. Else no
  // thread, and the line is sealed (sight.js).
  function placeMember(room, botId, turn) {
    const key = `${room.id}:${botId}`
    const known = typeof turn === 'string' ? turns.get(turn) : undefined
    const thread = typeof known?.threadId === 'string' ? threadsOf(room)[known.threadId] : undefined
    const list = requests.get(key) ?? []
    if (known?.key !== key || thread === undefined || list.length === 0 || list[0].n > known.first) return {}
    const since = list.filter(item => item.n >= known.first)
    if (since.some(item => item.scope === null || !covers(thread.scope, item.scope))) return {}
    return { threadId: known.threadId, scope: thread.scope }
  }

  // The departments of what a member's latest model request read: undefined before its first
  // request, null when not known. Its live text is that request's.
  const liveScope = (room, botId) => (requests.get(`${room.id}:${botId}`) ?? []).at(-1)?.scope

  // The turn of a member's latest model request, for a line a tool of that request posts.
  const liveTurn = (room, botId) => (requests.get(`${room.id}:${botId}`) ?? []).at(-1)?.exchange

  // The thread a running round answers: its first person's line, else its first placed
  // member's line, among the lines the round opened with. Not the lines from its start: a
  // held line it opens with can be older than another thread's. Fixed at its first turn.
  function roundThread(room, round, lines) {
    if (round === undefined || round === null || typeof round !== 'object') return undefined
    if (rounds.has(round)) return rounds.get(round)
    const opening = new Set(round.opening ?? [])
    const own = lines.filter(line => line.kind === undefined && typeof line.threadId === 'string' && opening.has(line.seq))
    const threadId = (own.find(line => line.botId === undefined) ?? own.find(isPlaced))?.threadId
    rounds.set(round, threadId)
    return threadId
  }

  // Whether a post may join the room's running round: a person's message only when it
  // replies to the thread that round answers.
  const joins = (room, post, reads) => !isOn(room) || !isPersonPost(post)
    || (current(room) !== undefined && placeOf(room, post.messageId, [], reads(post)).threadId === current(room))

  // A round about to start takes the thread of its first person's message, else of its first
  // member's post on a known thread; posts on other threads wait. `memberThread(post)` is a
  // member's post's thread, when known.
  function split(room, posts, reads, memberThread = () => undefined) {
    if (!isOn(room)) return [posts, []]
    const threadOf = post => (isPersonPost(post) ? placeOf(room, post.messageId, [], reads(post)).threadId : post.botId === undefined ? undefined : memberThread(post))
    const people = posts.filter(isPersonPost)
    const opener = people[0] ?? posts.find(post => threadOf(post) !== undefined)
    if (opener === undefined) return [posts, []]
    const first = threadOf(opener)
    // A person's message on a new thread has none yet; so the first is the round's.
    const stays = post => post === opener || (isPersonPost(post) ? first !== undefined && threadOf(post) === first : threadOf(post) === undefined || threadOf(post) === first)
    return [posts.filter(stays), posts.filter(post => !stays(post))]
  }

  return {
    current,
    threadsOf,
    noteAsked,
    noteMessage,
    placeOf,
    placePerson,
    placeMember,
    noteRequest,
    liveScope,
    liveTurn,
    roundThread,
    joins,
    split,
  }
}
