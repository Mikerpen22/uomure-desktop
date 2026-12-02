// Added for uomure (M4b): threads as protocol topics. A person's new message in a uomure
// room starts a thread named after its line (`G<seq>`, topic `t:G<seq>`). A reply names its
// thread and takes exactly that thread's departments, so it can never widen them. A member's
// lines belong to the thread of the turn it is answering, so a reply to a department-only
// message is department-only too. A room answers one thread at a time: a person's message on
// another thread waits for the running round instead of joining it.
const THREAD = /^G\d{1,12}$/
// Threads whose departments are remembered, newest last: far more than run at once.
const THREADS_KEPT = 1024
// Replies whose thread is remembered from `send`, also after the message is logged, when who
// it wakes is decided: enough for every room's queue, so no flood of other replies pushes one
// out first.
const ASKED_KEPT = 4096

const trim = (map, max) => { while (map.size > max) map.delete(map.keys().next().value) }

// A person's message in the room: from a person, never a Bot, a notice, a kickoff or a goal.
export const isPersonPost = post => post?.botId === undefined && typeof post?.messageId === 'string' && post.kickoff !== true && post.goal === undefined

export function createThreads({ settingsOf, isOn }) {
  // The thread a message replies to: by request id from `send`, then by message id.
  const asked = new Map()
  const replies = new Map()
  // Per room and member, the thread of the turn its model is answering now, and of the turn
  // uomure last built for it (for members whose model calls uomure never sees).
  const working = new Map()
  const prompted = new Map()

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

  // A member's line: the thread of the turn it is answering, else the room's current thread.
  function placeMember(room, botId) {
    const key = `${room.id}:${botId}`
    const threadId = working.get(key) ?? prompted.get(key) ?? current(room)
    if (threadId === undefined) return {}
    return { threadId, scope: threadsOf(room)[threadId]?.scope ?? [] }
  }

  // Whether a post may join the room's running round: a person's message only when it
  // replies to the thread that round answers.
  const joins = (room, post, reads) => !isOn(room) || !isPersonPost(post)
    || (current(room) !== undefined && placeOf(room, post.messageId, [], reads(post)).threadId === current(room))

  // A round about to start takes the first person's message's thread; the others wait.
  function split(room, posts, reads) {
    const people = posts.filter(isPersonPost)
    if (!isOn(room) || people.length === 0) return [posts, []]
    const first = placeOf(room, people[0].messageId, [], reads(people[0])).threadId
    const stays = post => !isPersonPost(post) || post === people[0] || (first !== undefined && placeOf(room, post.messageId, [], reads(post)).threadId === first)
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
    joins,
    split,
    // A member's turn was built on the room's current thread.
    prompted: (room, botId) => {
      const threadId = current(room)
      if (threadId !== undefined) prompted.set(`${room.id}:${botId}`, threadId)
      return threadId
    },
    // A member's model is answering the turn built on `threadId`.
    working: (room, botId, threadId) => { if (threadId !== undefined) working.set(`${room.id}:${botId}`, threadId) },
  }
}
