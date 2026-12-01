// uomure M1: the protocol watches group rooms that have `protocol: 'uomure'` and changes
// nothing in them. Each room line goes to the sidecar as a signed event; after the lines
// settle, the sidecar adjudicates, digests and compiles each member's context, and the
// room's details show what uomure would send next to what the room sent.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unpackedPath } from '../goal-skills.js'
import { findPython } from './python.js'
import { createSidecar } from './sidecar.js'

export const PROTOCOL = 'uomure'
// The per-agent context budget of the S4 enterprise benchmark.
export const CONTEXT_BUDGET = 220
const USER = 'user'
const ANTHROPIC = 'anthropic'
const TOPIC = 'room'
const REFRESH_DELAY_MS = 300
const SCRIPT = unpackedPath(fileURLToPath(new URL('./python/sidecar.py', import.meta.url)))

// The sidecar's own estimate (types.count_tokens): about four UTF-8 bytes a token.
export const countTokens = text => (text ? Math.max(1, Math.floor((Buffer.byteLength(text, 'utf8') + 3) / 4)) : 0)

const isOn = room => room?.protocol === PROTOCOL
// The user's own lines are the group Session's copy (`session: true`); they count like any other.
const isChatLine = line => line.kind === undefined && typeof line.text === 'string' && line.text.trim() !== ''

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
      role: line.botId === undefined ? 'human' : line.botId === room.admin ? 'admin' : 'member',
      kind: 'chat',
      topic: TOPIC,
      payload: line.text,
    })
  }
  return { events, round: current }
}

const agentsOf = (room, members) => [
  ...members.map(bot => ({ id: bot.id, role: bot.id === room.admin ? 'admin' : 'member', scopes: ['org'] })),
  { id: USER, role: 'human', human: true },
]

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

export function install(rt, { makeSidecar = defaultSidecar, refreshDelayMs = REFRESH_DELAY_MS } = {}) {
  let sidecar
  const configured = new Set()
  const rounds = new Map()
  const views = new Map()
  const roomSent = new Map()
  const queues = new Map()
  const timers = new Map()

  const membersOf = room => room.members.map(id => rt.botOf(id)).filter(Boolean)

  // One room's calls run in order, so its events reach the protocol in the room's order.
  const enqueue = (room, work) => {
    const run = (queues.get(room.id) ?? Promise.resolve()).then(work).catch((error) => {
      configured.delete(room.id)
      if (error?.code !== 'uomure/paused') rt.warn('uomure: %s in %s: %s', error?.code ?? 'error', room.name, error?.message ?? error)
    })
    queues.set(room.id, run)
    return run
  }

  const configure = room => sidecar.call('configure_room', { room: room.id, agents: agentsOf(room, membersOf(room)) })

  // A room the sidecar has not seen, or lost, gets its whole log again.
  async function sync(room) {
    await configure(room)
    const { events, round } = eventsOf(room, room.log ?? [])
    if (events.length > 0) await sidecar.call('ingest', { room: room.id, events })
    rounds.set(room.id, round)
    configured.add(room.id)
  }

  async function refresh(room) {
    if (!isOn(room)) return
    if (!configured.has(room.id)) await sync(room)
    else await configure(room)
    await sidecar.call('adjudicate', { room: room.id })
    const digest = await sidecar.call('digest', { room: room.id })
    const bots = {}
    for (const bot of membersOf(room)) {
      const context = await sidecar.call('compile_context', { room: room.id, agent: bot.id, budget: CONTEXT_BUDGET })
      bots[bot.id] = context.used_tokens
    }
    views.set(room.id, { headline: digest.headline, bots })
  }

  const scheduleRefresh = (room) => {
    clearTimeout(timers.get(room.id))
    timers.set(room.id, setTimeout(() => {
      timers.delete(room.id)
      void enqueue(room, () => refresh(room))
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

  const statusOf = (room) => {
    if (!isOn(room)) return 'off'
    if (sidecar?.status === 'refused') return 'refused'
    return sidecar?.available ? 'live' : 'paused'
  }

  const viewOf = (room) => {
    const status = statusOf(room)
    const view = status === 'live' ? views.get(room.id) : undefined
    return {
      roomId: room.id,
      status,
      headline: view?.headline ?? null,
      bots: status === 'off' ? [] : membersOf(room).map(bot => ({
        id: bot.id,
        name: bot.name,
        uomure: view?.bots[bot.id] ?? null,
        room: roomSent.get(`${room.id}:${bot.id}`) ?? null,
      })),
    }
  }

  rt.onRoomLine((room, line) => {
    if (!isOn(room) || !isChatLine(line) || ensureSidecar()?.available !== true) return
    void enqueue(room, async () => {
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
      views.delete(room.id)
      if (!body.on && sidecar?.available) void enqueue(room, () => sidecar.call('drop_room', { room: room.id }))
    } else if (name !== 'room') {
      throw Object.assign(new Error(`Unknown endpoint uomure-${name}`), { code: 'bot/not-found' })
    }
    if (isOn(room) && ensureSidecar()?.available) scheduleRefresh(room)
    return viewOf(room)
  }

  rt.uomureEndpoint = endpoint
  rt.uomure = {
    // The room lines DS Bot's own `roomPrompt` gave a member, rendered only for uomure rooms.
    sent(room, member, roomLines) {
      if (!isOn(room)) return
      roomSent.set(`${room.id}:${member.id}`, countTokens(roomLines()))
    },
    view: viewOf,
    // Every queued call has run: for checks.
    settled: () => Promise.all([...queues.values()]),
  }
  rt.ctx?.effect?.(() => () => sidecar?.stop(), 'uomure: sidecar')
}
