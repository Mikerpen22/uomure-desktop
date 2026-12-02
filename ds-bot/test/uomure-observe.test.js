// Added for uomure: rooms with the uomure protocol send their lines to the sidecar and show its
// digest, and nothing reaches it from other rooms or while it is down.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { eventsOf } from '../src/host/uomure/context.js'
import { install } from '../src/host/uomure/index.js'
import { SUBSTANTIVE_KIND } from '../src/host/uomure/reply-kind.js'

// An in-memory sidecar: records each call and answers like the real one in shape.
function fakeSidecar() {
  const listeners = new Set()
  const fake = {
    status: 'stopped',
    calls: [],
    get available() { return fake.status === 'live' },
    onStatus(listener) { listeners.add(listener) },
    start() { fake.set('live') },
    set(status) {
      fake.status = status
      for (const listener of listeners) listener(status)
    },
    async call(method, params) {
      if (fake.status !== 'live') throw Object.assign(new Error('paused'), { code: 'uomure/paused' })
      fake.calls.push([method, params])
      if (method === 'digest') return { headline: 'Round 1: 0 committed, 0 pending, 0 blocked' }
      return {}
    },
  }
  return fake
}

function makeRoom(rt, room) {
  rt.state.rooms[room.id] = room
  return room
}

function makeRt() {
  const listeners = []
  const bots = { ann: { id: 'ann', name: 'Ann' }, bob: { id: 'bob', name: 'Bob' } }
  const rt = {
    state: { rooms: {} },
    home: '/nowhere',
    warnings: [],
    saves: 0,
    onRoomLine: (listener) => { listeners.push(listener) },
    roomOf: id => rt.state.rooms[id],
    botOf: id => bots[id],
    load: async () => {},
    save: async () => { rt.saves += 1 },
    warn: (...args) => rt.warnings.push(args),
  }
  // What groups.js does with a drawn line: keep it in the log, then tell the listeners.
  rt.draw = (room, line) => {
    room.log = [...room.log, line]
    for (const listener of listeners) listener(room, line)
  }
  return rt
}

async function settle(rt) {
  await sleep(5)
  await rt.uomure.settled()
}

// What groups.js keeps of a user's message: the group Session's own copy.
const userLine = (seq, text) => ({ seq, text, who: 'User', session: true })
const botLine = (seq, botId, text) => ({ seq, botId, text, who: botId })

function setup() {
  const rt = makeRt()
  const sidecar = fakeSidecar()
  install(rt, { makeSidecar: () => sidecar, refreshDelayMs: 0 })
  const room = makeRoom(rt, { id: 'room-1', name: 'Design', members: ['ann', 'bob'], admin: 'ann', log: [userLine(1, 'hello team')] })
  return { rt, sidecar, room }
}

test('room lines map to signed-by-host events, a user line a directive opening each round', () => {
  const room = { admin: 'ann' }
  const { events, round } = eventsOf(room, [
    botLine(1, 'bob', 'early hello'),
    userLine(2, 'plan the launch'),
    botLine(3, 'ann', 'on it'),
    { seq: 4, kind: 'notice', reason: 'missed', who: 'DS Bot' },
    { seq: 5, botId: 'bob', text: '  ' },
    userLine(6, 'ship it'),
    botLine(7, 'bob', 'done'),
  ])
  assert.deepEqual(events.map(e => [e.id, e.round, e.sender, e.role]), [
    ['G1', 1, 'bob', 'member'], ['G2', 1, 'user', 'human'], ['G3', 1, 'ann', 'admin'], ['G6', 2, 'user', 'human'], ['G7', 2, 'bob', 'member'],
  ])
  // Only a bare acknowledgement is an ack (reply-kind.js): a greeting or "done" is substantive.
  assert.deepEqual(events.map(e => e.kind), [SUBSTANTIVE_KIND, 'human_directive', 'ack', 'human_directive', SUBSTANTIVE_KIND])
  assert.deepEqual(events.map(e => e.payload), ['bob: early hello', 'User: plan the launch', 'ann: on it', 'User: ship it', 'bob: done'])
  assert.ok(events.every(e => e.topic === 'room' && e.scope === undefined && e.signed === undefined))
  assert.equal(round, 2)
})

test('a room without the protocol never reaches the sidecar', async () => {
  const { rt, sidecar, room } = setup()
  rt.draw(room, botLine(2, 'ann', 'hi'))
  await settle(rt)
  assert.equal(sidecar.status, 'stopped')
  assert.deepEqual(sidecar.calls, [])
  assert.equal(rt.uomure.view(room).status, 'off')
})

test('turning the protocol on replays the log, then forwards each line and shows the digest', async () => {
  const { rt, sidecar, room } = setup()
  const view = await rt.uomureEndpoint('set', { roomId: room.id, on: true })
  assert.equal(room.protocol, 'uomure')
  assert.equal(rt.saves, 1)
  assert.equal(view.status, 'live')
  await settle(rt)
  assert.deepEqual(sidecar.calls.map(([method]) => method), ['configure_room', 'ingest', 'adjudicate', 'digest'])
  assert.deepEqual(sidecar.calls[0][1].agents, [
    { id: 'ann', role: 'admin', scopes: ['org'] }, { id: 'bob', role: 'member', scopes: ['org'] }, { id: 'user', role: 'human', human: true, scopes: ['org'] },
  ])
  assert.deepEqual(sidecar.calls[1][1].events.map(e => e.id), ['G1'])

  sidecar.calls.length = 0
  rt.draw(room, botLine(2, 'bob', 'I can take the copy'))
  rt.draw(room, { seq: 3, kind: 'done', botId: 'bob' })
  await settle(rt)
  const ingests = sidecar.calls.filter(([m]) => m === 'ingest')
  assert.deepEqual(ingests.map(([, p]) => p.events.map(e => [e.id, e.round, e.sender, e.payload])), [[['G2', 1, 'bob', 'bob: I can take the copy']]])
  const shown = await rt.uomureEndpoint('room', { roomId: room.id })
  assert.equal(shown.headline, 'Round 1: 0 committed, 0 pending, 0 blocked')
  assert.deepEqual(shown.bots, [
    { id: 'ann', name: 'Ann', role: '', limit: 0, tokens: null, lens: null, prose: 0 },
    { id: 'bob', name: 'Bob', role: '', limit: 0, tokens: null, lens: null, prose: 0 },
  ])
  assert.deepEqual(shown.gate, { waiting: [], committed: [], kept: [] })
})

test('while the sidecar is down the room reports paused and nothing is sent; it is replayed when back', async () => {
  const { rt, sidecar, room } = setup()
  await rt.uomureEndpoint('set', { roomId: room.id, on: true })
  await settle(rt)
  sidecar.set('down')
  assert.equal(rt.uomure.view(room).status, 'paused')
  assert.equal(rt.uomure.view(room).headline, null, 'no stale protocol view while paused')
  sidecar.calls.length = 0
  rt.draw(room, userLine(2, 'are you there?'))
  await settle(rt)
  assert.deepEqual(sidecar.calls, [])
  sidecar.set('live')
  await settle(rt)
  const methods = sidecar.calls.map(([method]) => method)
  assert.equal(methods[0], 'configure_room')
  assert.deepEqual(sidecar.calls[1][1].events.map(e => [e.id, e.round]), [['G1', 1], ['G2', 2]])
  assert.equal(rt.uomure.view(room).status, 'live')
  assert.deepEqual(rt.warnings, [], 'a paused sidecar is not a warning')
})

test('a refused protocol is reported as such', async () => {
  const { rt, sidecar, room } = setup()
  await rt.uomureEndpoint('set', { roomId: room.id, on: true })
  sidecar.set('refused')
  assert.equal(rt.uomure.view(room).status, 'refused')
})

test('turning it off drops the room from the sidecar', async () => {
  const { rt, sidecar, room } = setup()
  await rt.uomureEndpoint('set', { roomId: room.id, on: true })
  await settle(rt)
  sidecar.calls.length = 0
  const view = await rt.uomureEndpoint('set', { roomId: room.id, on: false })
  await settle(rt)
  assert.equal(room.protocol, undefined)
  assert.equal(view.status, 'off')
  assert.deepEqual(sidecar.calls, [['drop_room', { room: room.id }]])
})

test('the endpoints check what they are sent', async () => {
  const { rt, room } = setup()
  await assert.rejects(rt.uomureEndpoint('room', {}), { code: 'bot/invalid' })
  await assert.rejects(rt.uomureEndpoint('room', { roomId: 'nope' }), { code: 'bot/not-found' })
  await assert.rejects(rt.uomureEndpoint('set', { roomId: room.id, on: 'yes' }), { code: 'bot/invalid' })
  await assert.rejects(rt.uomureEndpoint('other', { roomId: room.id }), { code: 'bot/not-found' })
  assert.equal(room.protocol, undefined)
})

test('the Anthropic provider is offered only on a key the Host has and only until it is set up', async (t) => {
  const { rt } = setup()
  const saved = process.env.ANTHROPIC_API_KEY
  t.after(() => { if (saved === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = saved })
  let catalog = [{ provider: 'deepseek-official' }]
  rt.catalog = async () => catalog
  delete process.env.ANTHROPIC_API_KEY
  assert.deepEqual(await rt.uomureEndpoint('anthropic', {}), { offer: false })
  process.env.ANTHROPIC_API_KEY = 'test-key'
  assert.deepEqual(await rt.uomureEndpoint('anthropic', {}), { offer: true })
  catalog = [...catalog, { provider: 'anthropic' }]
  assert.deepEqual(await rt.uomureEndpoint('anthropic', {}), { offer: false })
})
