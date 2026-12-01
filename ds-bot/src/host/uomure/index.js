// uomure in group rooms that have `protocol: 'uomure'`. M1: each room line goes to the
// sidecar as a signed event and the room's details show the protocol's digest. M2: a
// member's irreversible actions go through `request_commit`, which the guard and F1
// adjudicate; a request above the member's limit waits on DS Bot's own approval card, and a
// person's answer becomes a stamp the protocol records. Prompts and wake rules stay DS Bot's.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { ROLE_MAX } from '../constants.js'
import { unpackedPath } from '../goal-skills.js'
import {
  COMMIT_DESCRIPTION, COMMIT_EVIDENCE, COMMIT_PARAMETERS, COMMIT_TOOL, DEFAULT_UNIT,
  approvalLines, cleanUnit, gateLines, parseCommitArgs, reasonKind, reply, requestEvent, stampEvent,
} from './gate.js'
import { findPython } from './python.js'
import { createSidecar } from './sidecar.js'

export const PROTOCOL = 'uomure'
const USER = 'user'
const ANTHROPIC = 'anthropic'
const TOPIC = 'room'
const REFRESH_DELAY_MS = 300
// How long a commit request waits for a sidecar that is starting before it reports paused.
const START_WAIT_MS = 10_000
const SCRIPT = unpackedPath(fileURLToPath(new URL('./python/sidecar.py', import.meta.url)))
const output = { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] }
// How a recorded outcome is replayed into a fresh sidecar.
const REPLAYED = { committed: 'committed', held: 'pending', kept: 'blocked' }

const isOn = room => room?.protocol === PROTOCOL
// The user's own lines are the group Session's copy (`session: true`); they count like any other.
const isChatLine = line => line.kind === undefined && typeof line.text === 'string' && line.text.trim() !== ''
const roomRole = (room, botId) => (botId === room.admin ? 'admin' : 'member')

// A user line opens a round; members' lines belong to the round they answer.
export function eventsOf(room, lines, round = 0) {
  let current = round
  const events = []
  for (const line of lines) {
    if (!isChatLine(line)) continue
    if (line.botId === undefined) current += 1
    events.push({
      id: `G${line.seq}`,
      round: Math.max(current, 1),
      sender: line.botId ?? USER,
      role: line.botId === undefined ? 'human' : roomRole(room, line.botId),
      kind: 'chat',
      topic: TOPIC,
      payload: line.text,
    })
  }
  return { events, round: current }
}

// A room's uomure settings and commit records. Every member has a role (its department, the
// authority its commits carry) and a limit; a limit of 0 means every commit needs a person.
const settingsOf = room => room.uomure ?? {}
const recordsOf = room => settingsOf(room).commits ?? []
const unitOf = room => settingsOf(room).unit ?? DEFAULT_UNIT
export const roleOf = (room, bot) => settingsOf(room).bots?.[bot.id]?.role ?? String(bot.role ?? '').trim().slice(0, ROLE_MAX)
export const limitOf = (room, botId) => settingsOf(room).bots?.[botId]?.limit ?? 0

function agentsOf(room, members) {
  const roles = new Set([...members.map(bot => roleOf(room, bot)), ...recordsOf(room).map(record => record.role)])
  roles.delete('')
  return [
    ...members.map((bot) => {
      const role = roleOf(room, bot)
      const limit = limitOf(room, bot.id)
      return { id: bot.id, role: roomRole(room, bot.id), scopes: role === '' ? ['org'] : ['org', role], ...(limit > 0 ? { mandate: limit } : {}) }
    }),
    // The one person in a room can stamp a commit for any role its members hold or held.
    { id: USER, role: 'human', human: true, scopes: ['org', ...roles] },
  ]
}

// The sidecar needs no keys or tokens from the Host's environment.
const ENV_KEPT = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL']
const sidecarEnv = env => Object.fromEntries(ENV_KEPT.filter(key => env[key] !== undefined).map(key => [key, env[key]]))

function defaultSidecar(rt) {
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
  // Held requests whose approval card is open in this process.
  const waiting = new Set()

  const membersOf = room => room.members.map(id => rt.botOf(id)).filter(Boolean)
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
  const putRecord = (room, record) => {
    const records = recordsOf(room)
    const known = records.some(item => item.id === record.id)
    return save(room, { commits: known ? records.map(item => (item.id === record.id ? record : item)) : [...records, record] })
  }

  const configure = room => sidecar.call('configure_room', { room: room.id, agents: agentsOf(room, membersOf(room)) })

  // A room the sidecar has not seen, or lost, gets its whole log again, then every commit
  // the gate decided. A request a person was asked about before uomure restarted lost its
  // card with it: it is not committed, and it is not asked again.
  async function sync(room) {
    await configure(room)
    const { events, round } = eventsOf(room, room.log ?? [])
    if (events.length > 0) await sidecar.call('ingest', { room: room.id, events })
    rounds.set(room.id, round)
    const stale = recordsOf(room).filter(record => record.outcome === 'held' && !waiting.has(record.id))
    for (const record of stale) await putRecord(room, { ...record, outcome: 'kept', reason: 'restarted', decided: 'withdrawn' })
    for (const record of recordsOf(room)) {
      await sidecar.call('replay', {
        room: room.id,
        event: requestEvent(record, roomRole(room, record.bot)),
        outcome: REPLAYED[record.outcome],
        ...(record.outcome === 'committed' ? { stamp: stampEvent(record) } : {}),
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
    await sidecar.call('adjudicate', { room: room.id })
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

  // The gate's first answer to a request: committed, kept out, or held for a person.
  async function gate(room, bot, request) {
    await ready(room)
    const next = (settingsOf(room).next ?? 0) + 1
    const record = { id: `C${next}`, bot: bot.id, role: roleOf(room, bot), round: Math.max(rounds.get(room.id) ?? 1, 1), ...request }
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
    const result = await sidecar.call('decide', { room: room.id, request: record.id, approved: true, stamp: stampEvent(record) })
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

  const statusOf = (room) => {
    if (!isOn(room)) return 'off'
    if (sidecar?.status === 'refused') return 'refused'
    return sidecar?.available ? 'live' : 'paused'
  }

  const viewOf = (room) => {
    const status = statusOf(room)
    if (status === 'off') return { roomId: room.id, status, headline: null, unit: unitOf(room), bots: [], gate: null }
    return {
      roomId: room.id,
      status,
      headline: status === 'live' ? headlines.get(room.id) ?? null : null,
      unit: unitOf(room),
      bots: membersOf(room).map(bot => ({ id: bot.id, name: bot.name, role: roleOf(room, bot), limit: limitOf(room, bot.id) })),
      gate: gateLines({ records: recordsOf(room), nameOf, limitOf: botId => limitOf(room, botId), unit: unitOf(room) }),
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
      const { events, round } = eventsOf(room, [line], rounds.get(room.id) ?? 0)
      rounds.set(room.id, round)
      await sidecar.call('ingest', { room: room.id, events })
    })
    scheduleRefresh(room)
  })

  async function endpoint(name, body) {
    await rt.load()
    // Whether DS Bot's Anthropic provider can be added on a key the Host already has.
    if (name === 'anthropic') {
      const keyed = (process.env.ANTHROPIC_API_KEY ?? '').trim() !== ''
      return { offer: keyed && !(await rt.catalog()).some(model => model.provider === ANTHROPIC) }
    }
    const roomId = body?.roomId
    if (typeof roomId !== 'string' || roomId === '') throw invalid('roomId must be a group id')
    const room = rt.roomOf(roomId)
    if (room === undefined) throw Object.assign(new Error('Unknown group chat'), { code: 'bot/not-found' })
    if (name === 'set') {
      if (typeof body.on !== 'boolean') throw invalid('on must be true or false')
      if (body.on) room.protocol = PROTOCOL
      else delete room.protocol
      await rt.save()
      clearTimeout(timers.get(room.id))
      timers.delete(room.id)
      configured.delete(room.id)
      headlines.delete(room.id)
      if (!body.on && sidecar?.available) enqueue(room, () => sidecar.call('drop_room', { room: room.id }))
    } else if (name === 'limits') {
      if (!isOn(room)) throw Object.assign(new Error('This group does not run uomure'), { code: 'bot/refused' })
      await setLimits(room, body)
    } else if (name !== 'room') {
      throw Object.assign(new Error(`Unknown endpoint uomure-${name}`), { code: 'bot/not-found' })
    }
    if (isOn(room) && ensureSidecar()?.available) scheduleRefresh(room)
    return viewOf(room)
  }

  // request_commit is offered only to members' Sessions in uomure rooms; tools.js asks.
  const offersCommit = id => isOn(rt.roomOf(rt.groupOwners?.get(id)?.roomId))

  rt.uomureEndpoint = endpoint
  rt.uomure = {
    hiddenTools: id => (offersCommit(id) ? [] : [COMMIT_TOOL]),
    scopeKey: id => (offersCommit(id) ? ':uomure' : ''),
    view: viewOf,
    // Every queued call has run: for checks.
    settled: () => Promise.all([...queues.values()]),
  }
  rt.ctx?.effect?.(() => () => sidecar?.stop(), 'uomure: sidecar')
}
