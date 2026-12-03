// uomure in group rooms that have `protocol: 'uomure'`. M1: each room line goes to the
// sidecar as a signed event and the room's details show the protocol's digest. M2: a
// member's irreversible actions go through `request_commit`, which the guard and F1
// adjudicate; a request above the member's limit waits on DS Bot's own approval card, and a
// person's answer becomes a stamp the protocol records. M3a: the protocol decides what each
// member reads (its compiled context replaces the transcript) and who a person's message
// wakes, and without the protocol a uomure room waits instead of falling back to DS Bot's.
// M3b: members see each other's results and calls but not their chatter, a person can
// send a message to some departments only, read_group_chat follows both rules, and the
// panel's lens shows what each member read on its latest turn. M4a: in team mode people
// sign in through the uomure Gateway (team.js); each person's lines carry their personId
// and name, each person is a human agent of their own, and their names are reserved. M4b:
// threads are protocol topics (threads.js), a reply keeps its thread's departments, each
// person picks departments of their own, and the Gateway shows each person only what their
// departments allow (sight.js). M4c: a member reads each thread apart (history.js,
// thread-view.js), and its lines go to the thread of the turn that wrote them (threads.js).
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { carryPrefixReusableCompaction } from '../cache-prefix.js'
import { ROLE_MAX } from '../constants.js'
import { unpackedPath } from '../goal-skills.js'
import { roomInvite } from '../room-message.js'
import { serviceOf } from '../services.js'
import { covers, isPlaced } from './audience.js'
import {
  CONTEXT_BUDGET, DEFAULT_TRANSPORT, PRIOR_FREE_BUDGET, SOLO, TRANSPORTS, UNKNOWN_PERSON, USER,
  eventsOf, isChatLine, isRoomTurn, roomHistory, roomRole, scopeOfLine, speakersOf, textOf,
} from './context.js'
import {
  COMMIT_DESCRIPTION, COMMIT_EVIDENCE, COMMIT_PARAMETERS, COMMIT_TOOL, DEFAULT_UNIT,
  approvalLines, cleanUnit, gateEntries, gateLines, parseCommitArgs, reasonKind, reply, requestEvent, stampEvent,
} from './gate.js'
import { lensOf } from './lens.js'
import { threadHistory } from './history.js'
import { findPython } from './python.js'
import { readGroupChat } from './reading.js'
import { createSidecar } from './sidecar.js'
import { canRead, createSight } from './sight.js'
import { createTeam } from './team.js'
import { threadView } from './thread-view.js'
import { createThreads } from './threads.js'
import { closeWithdrawnWaits } from './waits.js'

export const PROTOCOL = 'uomure'
const ANTHROPIC = 'anthropic'
const REFRESH_DELAY_MS = 300
// How long a commit request waits for a sidecar that is starting before it reports paused.
const START_WAIT_MS = 10_000
const SCRIPT = unpackedPath(fileURLToPath(new URL('./python/sidecar.py', import.meta.url)))
const output = { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] }
// How a recorded outcome is replayed into a fresh sidecar.
const REPLAYED = { committed: 'committed', held: 'pending', kept: 'blocked' }

// Sidecar failures that pass once it is running again: a uomure room waits them out.
const TRANSIENT = new Set(['uomure/paused', 'uomure/timeout', 'uomure/room_lost'])
// A member's turns whose DS Bot form is kept, to count what its history would carry.
const TURNS_KEPT = 64
const ROOM_HEAD = 'The group, as uomure gives it to you (it replaces the transcript; #G numbers are message numbers):'
const ROOM_EMPTY = 'uomure has nothing from the group for you yet.'
// Events per ingest when a room's whole history is sent again.
const SYNC_BATCH = 1000
// Event ids of a room line (G<seq>, a claim G<seq>.<n>, either for one department) and of a
// commit request or its stamp (C<n>, S<n>).
const LINE_EVENT = /^G(\d+)(?:\.\d+)?(?:~[^~]*~)?$/
const RECORD_EVENT = /^[CS](\d+)$/
// In team mode, and in a uomure room that has had a department-only line, a member keeps
// only these tools. Every other tool can carry text from one thread to the next (files, the
// shell, schedules, memory, subagents, its own Session's history, todos and goals,
// connectors) or reach the Host owner's own things, and a tool added later stays out until
// it is listed here. list_bots is out: it says what each Bot is working on, on any thread.
const TEAM_MEMBER_TOOLS = new Set([
  'request_commit', 'delegate_work', 'ask_back', 'answer_work', 'cancel_work', 'post_to_group', 'read_group_chat',
  'web_search', 'web_fetch',
])
const CLOSED_TOOL = name => `Tool "${name}" is closed in this group: it could carry one thread's lines to another.`
// A room's latest messages whose departments and sender its chat shows.
const SENT_KEPT = 256
// Messages whose departments and sender are remembered until they are logged and who they
// wake is decided: enough for every room's queue, so no flood of other messages pushes one
// out first.
const SENDERS_KEPT = 4096

const isOn = room => room?.protocol === PROTOCOL

// A room's uomure settings and commit records. Every member has a role (its department, the
// authority its commits carry) and a limit; a limit of 0 means every commit needs a person.
const settingsOf = room => room.uomure ?? {}
const recordsOf = room => settingsOf(room).commits ?? []
const unitOf = room => settingsOf(room).unit ?? DEFAULT_UNIT
const transportOf = room => (settingsOf(room).transport === 'f2_1' ? 'f2_1' : DEFAULT_TRANSPORT)
const budgetOf = room => (transportOf(room) === 'f2_1' ? PRIOR_FREE_BUDGET : CONTEXT_BUDGET)
export const roleOf = (room, bot) => settingsOf(room).bots?.[bot.id]?.role ?? String(bot.role ?? '').trim().slice(0, ROLE_MAX)
export const limitOf = (room, botId) => settingsOf(room).bots?.[botId]?.limit ?? 0
// The departments a person can send a message to: the roles the room's members hold.
// `org` is everyone's scope, never a department.
const departmentsOf = (room, members) => [...new Set(members.map(bot => roleOf(room, bot)).filter(role => role !== '' && role !== 'org'))]

// `people` is the team in team mode, else empty: then the one person, `user`, is the human.
export function agentsOf(room, members, people = []) {
  const roles = new Set([...members.map(bot => roleOf(room, bot)), ...recordsOf(room).map(record => record.role)])
  roles.delete('')
  // Until approvals are routed to people, the one who answers them (the user, or the Host
  // owner) can stamp a commit for any role the room's members hold or held.
  const humans = people.length === 0
    ? [{ id: USER, role: 'human', human: true, scopes: ['org', ...roles] }]
    : people.map(person => ({
      id: person.id,
      role: 'human',
      human: true,
      scopes: ['org', ...new Set([...person.departments, ...(person.hostOwner ? roles : [])])],
      mandate: person.limit,
    }))
  return [
    ...members.map((bot) => {
      const role = roleOf(room, bot)
      const limit = limitOf(room, bot.id)
      return { id: bot.id, role: roomRole(room, bot.id), scopes: role === '' ? ['org'] : ['org', role], ...(limit > 0 ? { mandate: limit } : {}) }
    }),
    ...humans,
  ]
}

// The sidecar needs no keys or tokens from the Host's environment.
const ENV_KEPT = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL']
const sidecarEnv = env => Object.fromEntries(ENV_KEPT.filter(key => env[key] !== undefined).map(key => [key, env[key]]))

// How the Host starts the sidecar; the parity run (scripts/uomure-parity.mjs) starts it the same way.
export function defaultSidecar(rt) {
  const python = findPython()
  if (python === undefined) return undefined
  return createSidecar({
    command: python,
    args: ['-I', '-B', SCRIPT, '--data-dir', join(rt.home, 'uomure')],
    cwd: dirname(SCRIPT),
    env: sidecarEnv(process.env),
    warn: (...args) => rt.warn(...args),
  })
}

const invalid = message => Object.assign(new Error(message), { code: 'bot/invalid' })
const paused = () => Object.assign(new Error('uomure is paused'), { code: 'uomure/paused' })

export function install(rt, { makeSidecar = defaultSidecar, refreshDelayMs = REFRESH_DELAY_MS, startWaitMs = START_WAIT_MS } = {}) {
  let sidecar
  const configured = new Set()
  const rounds = new Map()
  const headlines = new Map()
  const queues = new Map()
  const timers = new Map()
  // Per room, the members the protocol's last adjudication scheduled, and the protocol events
  // it dropped as unsigned (text that claimed another sender).
  const scheduled = new Map()
  const dropped = new Map()
  // Per member Session, the turns uomure built with the same turn as DS Bot built it; per
  // room and member, the room context tokens of its latest request with and without uomure.
  const turnsBy = new Map()
  const tokens = new Map()
  // Held requests whose approval card is open in this process.
  const waiting = new Set()
  // Per room and member, the sidecar's compiled context of its latest turn, for the lens.
  const lenses = new Map()
  // The departments each person's message was sent to, by message id, from the moment it
  // reached the room's Session: the selector may change before the message is logged.
  const sent = new Map()
  // The person each message came from in team mode, by message id, from the same moment.
  const senders = new Map()

  const membersOf = room => room.members.map(id => rt.botOf(id)).filter(Boolean)
  // Set below, once `save` is: the people, the Gateway and the admin endpoints.
  let team
  const teamPeople = () => (team?.on() ? team.people.people() : [])
  const threads = createThreads({ settingsOf, isOn })
  // Who a person's line without a personId is, and who stamps approvals.
  const ownerOf = () => {
    const owner = team?.on() ? team.people.hostOwner() : undefined
    return owner === undefined ? SOLO : { id: owner.id, name: owner.name }
  }
  const speakersFor = room => speakersOf(membersOf(room), { owner: ownerOf(), people: teamPeople() })
  const roomEvents = (room, lines, round) => eventsOf(room, lines, round, speakersFor(room), ownerOf())
  const ingest = async (room, events) => {
    const result = await sidecar.call('ingest', { room: room.id, events })
    if (result.unauthenticated?.length > 0) dropped.set(room.id, new Set([...dropped.get(room.id) ?? [], ...result.unauthenticated]))
  }
  const nameOf = botId => rt.botOf(botId)?.name ?? 'A former member'

  // One room's calls run in order, so its events reach the protocol in the room's order. The
  // caller gets the work's own result or error; a failure also makes the room sync again.
  const serial = (room, work) => {
    const run = (queues.get(room.id) ?? Promise.resolve()).then(work)
    queues.set(room.id, run.catch((error) => {
      configured.delete(room.id)
      if (error?.code !== 'uomure/paused') rt.warn('uomure: %s in %s: %s', error?.code ?? 'error', room.name, error?.message ?? error)
    }))
    return run
  }
  const enqueue = (room, work) => { serial(room, work).catch(() => {}) }

  const save = async (room, settings) => {
    room.uomure = { ...settingsOf(room), ...settings }
    await rt.save()
  }
  // Whether every reader of a thread sent to `audience` may read the event `id`: a person's
  // line, or a placed member's line (placedIn), whose departments it covers; a commit request or stamp
  // placed on such a thread. A null `audience` is a thread that is not known: only text for
  // everyone. Any other event is not allowed.
  const eventAllowed = (room, audience, lineOf) => (id) => {
    const seq = LINE_EVENT.exec(id)?.[1]
    if (seq !== undefined) {
      const line = lineOf(Number(seq))
      return line !== undefined && isChatLine(line) && placedIn(room)(line) && covers(audience ?? [], scopeOfLine(line))
    }
    const number = RECORD_EVENT.exec(id)?.[1]
    const record = number === undefined ? undefined : recordsOf(room).find(item => item.id === `C${number}`)
    return record !== undefined && typeof record.threadId === 'string' && covers(audience ?? [], record.scope ?? [])
  }
  // The room lines a compiled context names, from the room's recent log or its ledger.
  async function linesNamed(room, compiled) {
    const seqs = new Set([...(compiled.text ?? '').matchAll(/#G(\d+)/g), ...Object.keys(compiled.about ?? {}).map(id => /^G(\d+)/.exec(id) ?? [])]
      .map(match => Number(match[1])).filter(Number.isInteger))
    const recent = new Map((room.log ?? []).map(line => [line.seq, line]))
    const lines = new Map()
    for (const seq of seqs) {
      const line = recent.get(seq) ?? await rt.groupLine?.(room.id, seq).catch(() => undefined)
      if (line !== undefined) lines.set(seq, line)
    }
    return lines
  }
  // The thread a member's turn in `round` answers and its departments; null when not known.
  const turnView = (room, round) => {
    const threadId = threads.roundThread(room, round, room.log ?? [])
    const thread = threadId === undefined ? undefined : threads.threadsOf(room)[threadId]
    return thread === undefined ? null : { threadId, scope: thread.scope }
  }

  const putRecord = (room, record) => {
    const records = recordsOf(room)
    const known = records.some(item => item.id === record.id)
    return save(room, { commits: known ? records.map(item => (item.id === record.id ? record : item)) : [...records, record] })
  }

  // What a person sees through the Gateway: a message not yet logged goes where it was placed
  // when it arrived; a member's live text, where its thread goes.
  // A room's departments that ever had a department-only line, worked out once per run from
  // its whole history before a person first reads it, and again after state.json is read
  // again: the saved list can miss lines logged before it existed, or before a crash.
  const privateKnown = new Set()
  const knowPrivate = async (room) => {
    if (privateKnown.has(room.id)) return
    const lines = await rt.groupLinesAfter?.(room.id, 0) ?? room.log ?? []
    privateKnown.add(room.id)
    if (notePrivate(room, lines)) await rt.save()
  }
  const sight = createSight({
    rt,
    pendingScope: (room, messageId) => (sent.has(messageId) ? placeOf(room, { messageId }).scope : undefined),
    // A member's live text is its latest model request's, which read only this.
    memberScope: (room, botId) => threads.liveScope(room, botId) ?? undefined,
    ready: room => (isOn(room) ? knowPrivate(room) : undefined),
    checked: room => !isOn(room) || privateKnown.has(room.id),
  })
  team = createTeam(rt, { isOn, settingsOf, save, sight })

  const configure = room => sidecar.call('configure_room', { room: room.id, agents: agentsOf(room, membersOf(room), teamPeople()), transport: transportOf(room) })

  // A room the sidecar has not seen, or lost, gets its whole log again, then every commit
  // the gate decided. A request a person was asked about before uomure restarted lost its
  // card with it: it is not committed, and it is not asked again.
  async function sync(room) {
    await configure(room)
    // The room's whole recorded history: room.log keeps only the latest lines, and the
    // protocol must hold every directive, result and private message it ever had.
    const lines = await rt.groupLinesAfter?.(room.id, 0) ?? room.log ?? []
    const { events, round } = roomEvents(room, lines)
    if (notePrivate(room, lines)) await rt.save()
    for (let start = 0; start < events.length; start += SYNC_BATCH) await ingest(room, events.slice(start, start + SYNC_BATCH))
    rounds.set(room.id, round)
    const stale = recordsOf(room).filter(record => record.outcome === 'held' && !waiting.has(record.id))
    for (const record of stale) await putRecord(room, { ...record, outcome: 'kept', reason: 'restarted', decided: 'withdrawn' })
    for (const record of recordsOf(room)) {
      await sidecar.call('replay', {
        room: room.id,
        event: requestEvent(record, roomRole(room, record.bot)),
        outcome: REPLAYED[record.outcome],
        ...(record.outcome === 'committed' ? { stamp: stampEvent(record, ownerOf().id) } : {}),
      })
    }
    configured.add(room.id)
  }

  async function ready(room) {
    if (!isOn(room) || sidecar?.available !== true) throw paused()
    if (!configured.has(room.id)) await sync(room)
    else await configure(room)
  }

  async function refresh(room) {
    if (!isOn(room)) return
    await ready(room)
    const adjudication = await sidecar.call('adjudicate', { room: room.id })
    scheduled.set(room.id, adjudication.scheduled)
    const digest = await sidecar.call('digest', { room: room.id })
    headlines.set(room.id, digest.headline)
  }

  const scheduleRefresh = (room) => {
    clearTimeout(timers.get(room.id))
    timers.set(room.id, setTimeout(() => {
      timers.delete(room.id)
      enqueue(room, () => refresh(room))
    }, refreshDelayMs))
  }

  function ensureSidecar() {
    if (sidecar !== undefined) return sidecar
    watchRequests()
    sidecar = makeSidecar(rt)
    if (sidecar === undefined) return undefined
    sidecar.onStatus((status) => {
      // A started sidecar holds no rooms: every uomure room is sent again.
      configured.clear()
      if (status !== 'live') return
      for (const room of Object.values(rt.state?.rooms ?? {})) if (isOn(room)) scheduleRefresh(room)
    })
    sidecar.start()
    return sidecar
  }

  // The sidecar starts on first use; a commit request is worth waiting a moment for it. One
  // that is down or stopped is paused, and the request is answered at once.
  function whenLive() {
    const current = ensureSidecar()
    if (current?.status !== 'starting') return Promise.resolve(current?.available === true)
    return new Promise((resolve) => {
      let stop
      const done = (live) => { clearTimeout(timer); stop?.(); resolve(live) }
      const timer = setTimeout(() => done(false), startWaitMs)
      stop = current.onStatus((status) => { if (status === 'live' || status === 'refused') done(status === 'live') })
    })
  }

  // Waits for a live sidecar with no time limit, until `signal` aborts; false if it did.
  function untilLive(signal) {
    const current = ensureSidecar()
    if (current?.available === true) return Promise.resolve(true)
    if (signal?.aborted) return Promise.resolve(false)
    return new Promise((resolve) => {
      let stop
      const done = (live) => { stop?.(); signal?.removeEventListener('abort', onAbort); resolve(live) }
      const onAbort = () => done(false)
      signal?.addEventListener('abort', onAbort, { once: true })
      stop = current?.onStatus((status) => { if (status === 'live') done(true) })
    })
  }

  // Runs a round's protocol step once the sidecar is live, again after a failure the sidecar
  // recovers from, and never without it: a uomure room waits rather than run on DS Bot's
  // transcript. Undefined if the round was stopped while it waited.
  async function withProtocol(room, signal, work) {
    while (await untilLive(signal)) {
      try {
        return await serial(room, work)
      } catch (error) {
        if (!TRANSIENT.has(error?.code)) throw error
      }
    }
    return undefined
  }

  // Before a round: every line so far is with the protocol, and who it schedules is known.
  const beforeRound = (room, signal) => withProtocol(room, signal, () => refresh(room))

  // Who a person's message wakes. Naming members, or everyone, reaches them as in DS Bot;
  // otherwise the members the protocol scheduled, in DS Bot's order (admin first), one at a
  // time. A message sent to some departments wakes only members who can read it.
  function invite(room, members, mentions, post) {
    if (!isOn(room)) return undefined
    const scope = placeOf(room, post ?? {}).scope
    const reads = bot => scope.length === 0 || scope.includes(roleOf(room, bot))
    if (scope.length === 0 && (mentions.all || mentions.found.length > 0)) return undefined
    const named = mentions.all ? members : mentions.found
    const picked = new Set(named.length > 0 ? named.map(bot => bot.id) : scheduled.get(room.id) ?? [])
    const ordered = [...members.filter(bot => bot.id === room.admin), ...members.filter(bot => bot.id !== room.admin)]
    const ids = ordered.filter(bot => picked.has(bot.id) && reads(bot)).map(bot => bot.id)
    return roomInvite(ids, { ordered: ids.length > 1, reason: named.length > 0 ? 'user_mention' : 'uomure_scheduled' })
  }

  // A teammate's selector, else the Host owner's (or the one user's). A department the person
  // has left drops out; a choice left with none of theirs stays as it was, so a message never
  // goes to everyone that its sender meant for some departments only.
  function audienceOf(room, person) {
    if (person === undefined || person.hostOwner === true) return settingsOf(room).audience ?? []
    const chosen = settingsOf(room).audiences?.[person.id] ?? []
    const kept = chosen.filter(role => person.departments.includes(role))
    return kept.length > 0 ? kept : chosen
  }
  // Whether the sender of a message could read a thread: the Host owner reads every one.
  const readsAs = person => scope => person === undefined || person.hostOwner === true || canRead(person.departments, scope)
  const readsPost = post => readsAs(senders.get(post.messageId))
  // The departments a person's message goes to, before and as DS Bot logs it: a reply's
  // thread's, else those its sender's selector showed when the message reached the room's
  // Session, else those it shows now. A department no member holds any more stays: the
  // message then reaches nobody, never everyone. The room keeps what the selector showed,
  // so a restart before the message is logged does not send it to whatever it shows then.
  const arrivedTo = (room, messageId) => sent.get(messageId) ?? settingsOf(room).arrivals?.[messageId]
  function placeOf(room, post) {
    const sender = senders.get(post.messageId)
    return threads.placeOf(room, post.messageId, arrivedTo(room, post.messageId) ?? audienceOf(room, sender), readsAs(sender))
  }
  // In team mode a person's line names its person: the one who sent it through the Gateway,
  // else the Host owner. Its `who` is their name, which every window and member reads.
  // A message whose sender was not seen arriving (it waited across a restart) is from an
  // unknown person, never the Host owner: the protocol gets it unsigned and drops it.
  function personOf(room, line) {
    if (!team.on() || line.botId !== undefined || line.kind !== undefined) return {}
    const person = senders.get(line.messageId)
    return person === undefined ? { personId: UNKNOWN_PERSON, who: 'Someone' } : { personId: person.id, who: person.name }
  }
  // A logged line takes its departments and its person onto its record; the chat shows
  // them on the message (the lock, the sender's name), which it finds by the message's
  // event number in the room's Session.
  const remember = (room, field, key, value) => {
    const kept = Object.entries(settingsOf(room)[field] ?? {}).slice(-(SENT_KEPT - 1))
    room.uomure = { ...settingsOf(room), [field]: Object.fromEntries([...kept, [key, value]]) }
  }
  function placeLine(room, line, seq) {
    if (!isOn(room) || line.kind !== undefined) return {}
    if (line.botId !== undefined) return threads.placeMember(room, line.botId, line.turn)
    const sender = senders.get(line.messageId)
    return threads.placePerson(room, line, seq, arrivedTo(room, line.messageId) ?? audienceOf(room, sender), readsAs(sender))
  }
  // The departments that ever had a department-only line in the room (see sealedFrom), and
  // the first such line (see isPlaced); true when either is new.
  const notePrivate = (room, lines) => {
    const scoped = lines.filter(line => scopeOfLine(line).length > 0)
    const known = settingsOf(room).privateDepartments ?? []
    const departments = [...new Set([...known, ...scoped.flatMap(scopeOfLine)])]
    const first = Math.min(settingsOf(room).privateFrom ?? Infinity, ...scoped.map(line => line.seq).filter(Number.isInteger))
    if (departments.length === known.length && first === (settingsOf(room).privateFrom ?? Infinity)) return false
    room.uomure = { ...settingsOf(room), privateDepartments: departments, ...(Number.isFinite(first) ? { privateFrom: first } : {}) }
    return true
  }
  // Whether a member's line may be read on another thread than its own: placed, or written
  // before the room's first department-only line. Known once the room's history was read.
  const placedIn = room => line => isPlaced(line, settingsOf(room).privateFrom ?? Infinity)
  // Whether a member's tools that keep text beyond its thread are closed in the room: once a
  // department-only line was written there, or while teammates may read it.
  const closes = room => team.on() || settingsOf(room).privateFrom !== undefined
  // The tools a member's own Session keeps in a uomure room that closes; undefined in any
  // other Session. A model that takes its tools as updates in its history reads them from its
  // Agent, not the request's list, so tools.js restricts the others there too, and a call is
  // refused whatever list it came from.
  const keptTools = (id) => {
    const room = rt.roomOf(rt.groupOwners?.get(id)?.roomId)
    return isOn(room) && closes(room) ? TEAM_MEMBER_TOOLS : undefined
  }
  const closesTool = (id, name) => keptTools(id)?.has(name) === false
  function scopeLine(room, line, seq) {
    const { threadId, scope = [] } = placeLine(room, line, seq)
    notePrivate(room, [{ seq, scope }])
    // A chat line's thread and departments are only ever what placing it says, whatever the
    // line came with.
    const placed = isOn(room) && line.kind === undefined ? { threadId, scope: scope.length > 0 ? scope : undefined } : {}
    const scoped = { ...placed, ...personOf(room, line) }
    const key = Number.isInteger(line.eventSeq) ? `${line.eventSession ?? room.id}:${line.eventSeq}` : line.messageId
    if (key === undefined) return scoped
    if (scoped.scope !== undefined && line.botId === undefined) remember(room, 'sentTo', key, scoped.scope)
    if (scoped.personId !== undefined && scoped.personId !== UNKNOWN_PERSON && isOn(room)) remember(room, 'sentBy', key, scoped.who)
    return scoped
  }
  const noteSent = async ({ agent, message } = {}) => {
    const room = rt.roomOf(agent?.id ?? agent?.session?.id)
    if (message?.source?.kind !== 'user' || room === undefined) return
    const ids = new Set([message.id, message.messageId].filter(key => typeof key === 'string'))
    const person = team.senderOf(message.source.rpcId)
    if (person !== undefined) for (const id of ids) senders.set(id, person)
    while (senders.size > SENDERS_KEPT) senders.delete(senders.keys().next().value)
    if (!isOn(room)) return
    threads.noteMessage(message.source.rpcId, ids)
    const audience = audienceOf(room, person)
    for (const id of ids) sent.set(id, audience)
    while (sent.size > SENDERS_KEPT) sent.delete(sent.keys().next().value)
    const kept = Object.entries(settingsOf(room).arrivals ?? {}).slice(-(SENT_KEPT - ids.size))
    await save(room, { arrivals: Object.fromEntries([...kept, ...[...ids].map(id => [id, audience])]) })
  }

  // A member's turn prompt: DS Bot's prompt with the protocol's compiled context in place of
  // the room's lines. `build(roomPart)` is DS Bot's own roomPrompt; without a part it builds
  // the turn as DS Bot would, which is kept to count what DS Bot would have sent.
  // M4c: the compiled context keeps only what every reader of the turn's thread may read.
  async function prompt(room, member, sessionId, build, signal, round) {
    const view = turnView(room, round)
    const whole = await withProtocol(room, signal, async () => {
      await ready(room)
      await knowPrivate(room)
      return sidecar.call('compile_context', { room: room.id, agent: member.id, budget: budgetOf(room) })
    })
    const lines = whole === undefined ? new Map() : await linesNamed(room, whole)
    const compiled = whole === undefined ? undefined : threadView(whole, eventAllowed(room, view?.scope ?? null, seq => lines.get(seq)))
    const built = build(compiled?.text ? `${ROOM_HEAD}\n${compiled.text}` : ROOM_EMPTY)
    if (compiled !== undefined) {
      lenses.set(`${room.id}:${member.id}`, { compiled, scope: view?.scope ?? null })
      const turns = turnsBy.get(sessionId) ?? []
      turnsBy.set(sessionId, [...turns, { text: built.text, raw: build().text, threadId: view?.threadId ?? null, scope: view?.scope ?? null }].slice(-TURNS_KEPT))
    }
    return built
  }

  const builtTurn = (sessionId, text) => (turnsBy.get(sessionId) ?? []).findLast(item => text.endsWith(item.text))
  // The same turn as DS Bot would have built it, for a turn uomure built.
  const rawOf = sessionId => (text) => {
    const turn = builtTurn(sessionId, text)
    return turn === undefined ? undefined : `${text.slice(0, text.length - turn.text.length)}${turn.raw}`
  }

  // A member's model request in a uomure room carries only its latest room turn; earlier
  // ones are stubbed (see roomHistory). Counts both figures the panel shows. The listener
  // goes first, so every DS Bot hook after it (cache affinity, usage) sees the request the
  // model gets; it is added the first time a uomure room needs the protocol, so a Host
  // without uomure rooms keeps DS Bot's own chain of request listeners.
  // The listener that notes which departments a message was sent to is added then too.
  const rewritten = new WeakSet()
  let watching = false
  let noting = false
  // Also from the moment team mode is on, for every room's messages.
  const watchSent = () => {
    if (noting) return
    noting = true
    rt.ctx?.on?.('agent/inbox/inserted', noteSent)
  }
  const watchRequests = () => {
    if (watching) return
    watching = true
    rt.ctx?.on?.('llm/stream', rewriteRequest, { prepend: true })
    watchSent()
  }
  // A message that opens a segment of a member's history (history.js): a room turn uomure
  // built, with its thread's departments, or anything else that reached the member, whose
  // thread is not known. Stateless DSH turn-context attachments (`runtime-context`,
  // `skill-catalog`, `time-context`) follow a room turn inside the same request and carry
  // no cross-thread chat text, so they stay with the opening turn like unsourced messages.
  const TURN_CONTEXT_KINDS = new Set(['runtime-context', 'skill-catalog', 'time-context'])
  const labelOf = (room, sessionId) => (message) => {
    if (isRoomTurn(message, room.id)) {
      const turn = builtTurn(sessionId, textOf(message))
      return Array.isArray(turn?.scope) ? { scope: turn.scope, threadId: turn.threadId } : null
    }
    if (TURN_CONTEXT_KINDS.has(message.source?.kind)) return undefined
    return message.source !== undefined && message.source !== null ? null : undefined
  }
  function rewriteRequest(options, next) {
    if (rt.isCacheAffinityRewritten?.(options) || rewritten.has(options.messages) || !Array.isArray(options.messages)) return next()
    const sessionId = rt.originalSessionId?.(options) ?? options.sessionId
    const owner = rt.groupOwners?.get(sessionId)
    const room = rt.roomOf(owner?.roomId)
    if (!isOn(room)) return next()
    // The thread the request answers, and only what its readers may all read.
    const own = threadHistory(options.messages, labelOf(room, sessionId))
    threads.noteRequest(room, owner.botId, { exchange: own.opener?.source?.exchangeId, threadId: own.view?.threadId ?? null, scope: own.view?.scope ?? null })
    const history = roomHistory(own.messages, room.id, rawOf(sessionId))
    tokens.set(`${room.id}:${owner.botId}`, { uomure: history.uomure, without: history.without })
    const llm = serviceOf(rt.ctx, 'llm')
    const tools = Array.isArray(options.tools) && options.tools.some(tool => closesTool(sessionId, tool?.name)) ? options.tools.filter(tool => !closesTool(sessionId, tool?.name)) : options.tools
    if ((history.messages === options.messages && tools === options.tools) || llm === undefined) return next()
    const fresh = [...history.messages]
    rewritten.add(fresh)
    rt.carryUsageTag?.(options.messages, fresh)
    return llm.stream(carryPrefixReusableCompaction(options, { ...options, messages: fresh, ...(tools === undefined ? {} : { tools }) }))
  }

  // The gate's first answer to a request: committed, kept out, or held for a person.
  async function gate(room, bot, request) {
    await ready(room)
    const next = (settingsOf(room).next ?? 0) + 1
    // The thread of the turn asking, as for the member's lines; none when it cannot be placed.
    const placed = threads.placeMember(room, bot.id, threads.liveTurn(room, bot.id))
    const record = { id: `C${next}`, bot: bot.id, role: roleOf(room, bot), round: Math.max(rounds.get(room.id) ?? 1, 1), ...request, ...placed }
    const result = await sidecar.call('commit', { room: room.id, event: requestEvent(record, roomRole(room, bot.id)) })
    const kind = reasonKind(result.reason)
    const decided = result.outcome === 'committed' || result.outcome === 'held'
      ? { ...record, outcome: result.outcome }
      : { ...record, outcome: 'kept', reason: kind, ...(kind === 'other' ? { note: String(result.reason).slice(0, 200) } : {}) }
    if (decided.outcome === 'held') waiting.add(decided.id)
    await save(room, { next, commits: [...recordsOf(room), decided] })
    return decided
  }

  // A person's answer to a held request, recorded by the protocol.
  async function decide(room, record, answer) {
    await ready(room)
    if (answer !== 'approved') {
      await sidecar.call('decide', { room: room.id, request: record.id, approved: false })
      return { ...record, outcome: 'kept', reason: answer, decided: answer }
    }
    const result = await sidecar.call('decide', { room: room.id, request: record.id, approved: true, stamp: stampEvent(record, ownerOf().id) })
    if (result.outcome === 'committed') return { ...record, outcome: 'committed', decided: 'approved' }
    const kind = reasonKind(result.reason)
    return { ...record, outcome: 'kept', reason: kind, decided: 'approved', ...(kind === 'other' ? { note: String(result.reason).slice(0, 200) } : {}) }
  }

  async function askPerson(room, bot, record, exec) {
    const lines = approvalLines({ record, bot: bot.name, limit: limitOf(room, bot.id), unit: unitOf(room) }).join('\n')
    const outcome = await (rt.requestActionApproval?.({
      agent: exec.agent,
      toolName: COMMIT_TOOL,
      ...(exec.callId !== undefined ? { callId: exec.callId } : {}),
      reason: lines,
      displayReason: { en: lines },
      ...(exec.signal ? { signal: exec.signal } : {}),
    }, { kind: COMMIT_EVIDENCE, topic: record.topic, summary: record.summary, amount: record.amount }) ?? 'unavailable')
    const answer = outcome === 'allowed-once' ? 'approved' : outcome === 'rejected' ? 'denied' : 'withdrawn'
    let final
    try {
      final = await serial(room, () => decide(room, record, answer))
    } catch {
      // Paused, off or failing: whatever the person said, nothing is committed.
      final = { ...record, outcome: 'kept', reason: answer === 'approved' ? 'paused' : answer, decided: answer }
    } finally {
      waiting.delete(record.id)
    }
    await putRecord(room, final)
    scheduleRefresh(room)
    return final.outcome === 'committed' ? reply.approved(final) : reply.keptOut(final, bot.name)
  }

  async function requestCommit(args, exec) {
    await rt.load()
    const owner = rt.groupOwners?.get(exec.agent?.id)
    const room = rt.roomOf(owner?.roomId)
    const bot = rt.botOf(owner?.botId)
    if (!isOn(room) || bot === undefined) return `${COMMIT_TOOL} works only in a group that runs uomure.`
    const parsed = parseCommitArgs(args)
    if (parsed.error !== undefined) return `Not sent: ${parsed.error}`
    if (!(await whenLive())) return reply.paused()
    let record
    try {
      record = await serial(room, () => gate(room, bot, parsed.request))
    } catch (error) {
      return error?.code === 'uomure/paused' ? reply.paused() : reply.failed()
    }
    scheduleRefresh(room)
    if (record.outcome === 'committed') return reply.committed(record)
    if (record.outcome === 'kept') return reply.keptOut(record, bot.name)
    return askPerson(room, bot, record, exec)
  }

  rt.addTeamTool?.(defineTool({ name: COMMIT_TOOL, description: COMMIT_DESCRIPTION, parameters: COMMIT_PARAMETERS, output, execute: requestCommit }))
  rt.ctx?.tools?.guard?.(exec => (closesTool(exec.agent?.id, exec.name) ? CLOSED_TOOL(exec.name) : undefined))

  // delegate_work's call line belongs to the turn that made it, which placeMember finds in
  // the room only when the calling Session is the member's own there. Any other post, such as
  // post_to_group's from outside the room, has no turn and stays sealed.
  const postToRoom = rt.postToRoom
  if (typeof postToRoom === 'function') {
    rt.postToRoom = (room, sender, text, extra = {}, ...rest) => postToRoom(room, sender, text, isOn(room) && extra.turn === undefined && extra.externalPost !== true && typeof extra.callerExchangeId === 'string'
      ? { ...extra, turn: extra.callerExchangeId }
      : extra, ...rest)
  }

  const statusOf = (room) => {
    if (!isOn(room)) return 'off'
    if (sidecar?.status === 'refused') return 'refused'
    return sidecar?.available ? 'live' : 'paused'
  }

  // `person` is a teammate asking through the Gateway, who reads only their departments;
  // undefined for the Host owner's own window.
  // The lens is what the member read on its latest turn's thread: a person who cannot read
  // that thread sees only its departments. A turn whose thread is not known read only what
  // everyone may read.
  const lensFor = (room, bot, person) => {
    const { compiled, scope } = lenses.get(`${room.id}:${bot.id}`) ?? {}
    if (compiled === undefined) return null
    const you = person?.id ?? ownerOf().id
    const nameOf = id => (id === you || (person === undefined && id === USER) ? 'you' : rt.botOf(id)?.name ?? team.people.person(id)?.name ?? 'A former member')
    const recordOf = id => recordsOf(room).find(record => record.id === id)
    const reads = person === undefined ? undefined : scope => canRead(person.departments, scope === 'org' ? [] : [scope])
    const lens = lensOf({ compiled, nameOf, recordOf, tokens: tokens.get(`${room.id}:${bot.id}`), reads })
    if (person === undefined || scope === null || canRead(person.departments, scope)) return lens
    return { ...lens, read: [{ hidden: `${scope.join(' and ')} only` }], keptOut: [], blocked: [] }
  }

  const viewOf = (room, person) => {
    const status = statusOf(room)
    const transport = transportOf(room)
    if (status === 'off') return { roomId: room.id, status, transport, headline: null, unit: unitOf(room), bots: [], gate: null, ledger: [], dropped: 0 }
    const shownRecords = recordsOf(room).filter(record => person === undefined || (typeof record.threadId === 'string' && canRead(person.departments, record.scope ?? [])))
    const gateOf = { records: shownRecords, nameOf, limitOf: botId => limitOf(room, botId), unit: unitOf(room) }
    return {
      roomId: room.id,
      status,
      transport,
      headline: status === 'live' ? headlines.get(room.id) ?? null : null,
      unit: unitOf(room),
      bots: membersOf(room).map(bot => ({
        id: bot.id, name: bot.name, role: roleOf(room, bot), limit: limitOf(room, bot.id), tokens: tokens.get(`${room.id}:${bot.id}`) ?? null,
        lens: lensFor(room, bot, person),
      })),
      dropped: dropped.get(room.id)?.size ?? 0,
      gate: gateLines(gateOf),
      ledger: gateEntries(gateOf),
    }
  }

  // Roles and limits for the room's members, and the unit their limits are in.
  async function setLimits(room, body) {
    const unit = body.unit === undefined ? unitOf(room) : cleanUnit(body.unit)
    if (body.botId === undefined) return save(room, { unit })
    const bot = room.members.includes(body.botId) ? rt.botOf(body.botId) : undefined
    if (bot === undefined) throw invalid('botId must be a member of this group')
    const current = { role: roleOf(room, bot), limit: limitOf(room, bot.id) }
    const role = body.role === undefined ? current.role : String(body.role).trim().slice(0, ROLE_MAX)
    const limit = body.limit === undefined ? current.limit : body.limit
    if (typeof limit !== 'number' || !Number.isFinite(limit) || limit < 0) throw invalid('limit must be a number of 0 or more')
    // A held request is weighed again on every round: a higher limit would commit it unasked.
    if (limit > current.limit && recordsOf(room).some(record => record.bot === bot.id && waiting.has(record.id))) {
      throw Object.assign(new Error(`Answer ${bot.name}'s waiting request before raising its limit`), { code: 'bot/refused' })
    }
    return save(room, { unit, bots: { ...settingsOf(room).bots, [bot.id]: { role, limit } } })
  }

  rt.onRoomLine((room, line) => {
    if (!isOn(room) || !isChatLine(line) || ensureSidecar()?.available !== true) return
    enqueue(room, async () => {
      if (!configured.has(room.id)) return
      const { events, round } = roomEvents(room, [line], rounds.get(room.id) ?? 0)
      rounds.set(room.id, round)
      if (events.length > 0) await ingest(room, events)
    })
    scheduleRefresh(room)
  })

  // Team mode changes who every human line is from: each uomure room is sent again whole.
  const resyncAll = () => {
    for (const room of Object.values(rt.state?.rooms ?? {}).filter(isOn)) {
      configured.delete(room.id)
      if (sidecar?.available) enqueue(room, () => sidecar.call('drop_room', { room: room.id }))
      scheduleRefresh(room)
    }
  }

  async function endpoint(name, body, meta) {
    await rt.load()
    const wasOn = team.on()
    const managed = await team.endpoint(name, body ?? {}, meta)
    if (managed !== undefined) {
      if (team.on()) watchSent()
      if (team.on() !== wasOn) resyncAll()
      return managed
    }
    // Whether DS Bot's Anthropic provider can be added on a key the Host already has.
    if (name === 'anthropic') {
      const keyed = (process.env.ANTHROPIC_API_KEY ?? '').trim() !== ''
      return { offer: keyed && !(await rt.catalog()).some(model => model.provider === ANTHROPIC) }
    }
    const roomId = body?.roomId
    if (typeof roomId !== 'string' || roomId === '') throw invalid('roomId must be a group id')
    const room = rt.roomOf(roomId)
    if (room === undefined) throw Object.assign(new Error('Unknown group chat'), { code: 'bot/not-found' })
    // A teammate through the Gateway, who may only read the room and pick their own departments.
    const person = meta?.remote === true ? meta.person : undefined
    if (person !== undefined && name !== 'room' && name !== 'audience') throw Object.assign(new Error('Only the Host owner can change this'), { code: 'bot/refused' })
    if (name === 'set') {
      if (typeof body.on !== 'boolean') throw invalid('on must be true or false')
      if (body.transport !== undefined) {
        if (!TRANSPORTS.includes(body.transport)) throw invalid(`transport must be one of ${TRANSPORTS.join(', ')}`)
        room.uomure = { ...settingsOf(room), transport: body.transport }
      }
      if (body.on) room.protocol = PROTOCOL
      else delete room.protocol
      await rt.save()
      clearTimeout(timers.get(room.id))
      timers.delete(room.id)
      configured.delete(room.id)
      headlines.delete(room.id)
      scheduled.delete(room.id)
      if ((!body.on || body.transport !== undefined) && sidecar?.available) enqueue(room, () => sidecar.call('drop_room', { room: room.id }))
    } else if (name === 'transport') {
      if (!isOn(room)) throw Object.assign(new Error('This group does not run uomure'), { code: 'bot/refused' })
      if (!TRANSPORTS.includes(body.transport)) throw invalid(`transport must be one of ${TRANSPORTS.join(', ')}`)
      if (transportOf(room) !== body.transport) {
        await save(room, { transport: body.transport })
        clearTimeout(timers.get(room.id))
        timers.delete(room.id)
        configured.delete(room.id)
        headlines.delete(room.id)
        scheduled.delete(room.id)
        if (sidecar?.available) enqueue(room, () => sidecar.call('drop_room', { room: room.id }))
      }
    } else if (name === 'limits') {
      if (!isOn(room)) throw Object.assign(new Error('This group does not run uomure'), { code: 'bot/refused' })
      await setLimits(room, body)
    } else if (name === 'audience') {
      if (!isOn(room)) throw Object.assign(new Error('This group does not run uomure'), { code: 'bot/refused' })
      const departments = departmentsOf(room, membersOf(room))
      if (!Array.isArray(body.departments) || body.departments.some(role => !departments.includes(role))) {
        throw invalid('departments must be roles of this group\'s members')
      }
      // A teammate picks among their own departments; the Host owner among the room's.
      if (person !== undefined && body.departments.some(role => !person.departments.includes(role))) {
        throw Object.assign(new Error('You can send only to departments you are in'), { code: 'bot/refused' })
      }
      const chosen = [...new Set(body.departments)]
      await save(room, person === undefined ? { audience: chosen } : { audiences: { ...settingsOf(room).audiences, [person.id]: chosen } })
    } else if (name !== 'room') {
      throw Object.assign(new Error(`Unknown endpoint uomure-${name}`), { code: 'bot/not-found' })
    }
    if (isOn(room) && ensureSidecar()?.available) scheduleRefresh(room)
    if (person !== undefined && isOn(room)) await knowPrivate(room)
    return viewOf(room, person)
  }

  // request_commit is offered only to members' Sessions in uomure rooms; tools.js asks.
  const offersCommit = id => isOn(rt.roomOf(rt.groupOwners?.get(id)?.roomId))

  rt.uomureEndpoint = endpoint
  // The team: for checks.
  rt.uomureTeam = team
  rt.uomure = {
    isOn,
    // groups.js: the goal is left out of members' turns where the admin member may have
    // written into it what only some departments may read.
    hidesGoal: room => isOn(room) && settingsOf(room).privateFrom !== undefined,
    // store.js read state.json again: what it says about each room's history is read again.
    reloaded: () => privateKnown.clear(),
    beforeRound,
    invite,
    prompt,
    // DS Bot's startup reconciler (resume.js) calls this before its own orphan cleanup.
    closeWithdrawnWaits: (db) => {
      try {
        closeWithdrawnWaits(rt, db)
      } catch (error) {
        rt.warn('uomure: closing withdrawn commit approvals failed: %s', error?.message ?? error)
      }
    },
    // tools.js: the team tools a member's Session is not offered, and the tools it keeps where
    // its room closes. scopeKey changes with either, so the Session's team tools follow.
    hiddenTools: id => [
      ...(offersCommit(id) ? [] : [COMMIT_TOOL]),
      ...(keptTools(id) === undefined ? [] : rt.teamTools.map(def => def.name).filter(name => !TEAM_MEMBER_TOOLS.has(name))),
    ],
    keptTools,
    // groups.js: the thread and departments a line goes to and the person it is from, kept on its record.
    scopeLine,
    // groups.js: whether a person's message joins the running round (only on its thread),
    // and which of the posts a round is about to start with wait for a later one.
    joins: (room, post) => threads.joins(room, post, readsPost),
    // A member's post is on the thread of its logged line, else of the turn that wrote it.
    splitThreads: (room, posts) => threads.split(room, posts, readsPost, post => (typeof post.logged === 'number'
      ? room.log.find(line => line.seq === post.logged)?.threadId
      : threads.placeMember(room, post.botId, post.turn).threadId)),
    // channel.js: the thread a message replies to, by its request id.
    noteReply: (requestId, threadId) => threads.noteAsked(requestId, threadId),
    // read_group_chat in a uomure room, for the Bot `readerId` in the Session `sessionId`: only
    // lines every reader of the thread its model is answering in the room may read. From any
    // other Session, only lines for everyone.
    readGroupChat: async (room, readerId, args, sessionId) => {
      await knowPrivate(room)
      const members = membersOf(room)
      const reader = members.find(bot => bot.id === readerId)
      const owner = rt.groupOwners?.get(sessionId)
      const own = owner?.roomId === room.id && owner?.botId === readerId
      const audience = (own ? threads.liveScope(room, readerId) : undefined) ?? []
      const inView = line => placedIn(room)(line) && covers(audience, scopeOfLine(line))
      return readGroupChat(rt, { room, role: reader === undefined ? undefined : roleOf(room, reader), inView, speakers: speakersFor(room), nameOf, owner: ownerOf() }, args)
    },
    scopeKey: id => `${offersCommit(id) ? ':uomure' : ''}${keptTools(id) === undefined ? '' : ':closed'}`,
    view: viewOf,
    // Every queued call has run: for checks.
    settled: () => Promise.all([...queues.values()]),
    // The running sidecar: for checks.
    sidecar: () => sidecar,
  }
  rt.ctx?.effect?.(() => () => sidecar?.stop(), 'uomure: sidecar')
  // The Gateway listens while team mode is on, once the team is loaded.
  rt.ctx?.effect?.(() => {
    void rt.load?.().then(() => { if (team.on()) watchSent(); return team.reconcile() }, error => rt.warn('uomure: %s', error?.message ?? error))
    return () => team.stop()
  }, 'uomure: gateway')
}
