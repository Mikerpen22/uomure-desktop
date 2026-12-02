// Added for uomure (M4b): what each person sees through the Gateway. A thread sent to Finance
// reaches Ken (Engineering) only as a "Finance only" row, in every answer he can ask for: the
// team, the channel's messages, a round's rows, the lens and the @mentions. Rin (Finance) reads
// it whole and the Host owner's own window sees everything. A person picks only their own
// departments, on the Host as well as at the Gateway. Against the real Host and sidecar.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allowedEndpoints } from '../src/host/uomure/gateway/allowlist.js'
import { findPython } from '../src/host/uomure/python.js'
import { createSight } from '../src/host/uomure/sight.js'
import { answerRest, capturePrompts, delivered, firmOf } from './uomure-host.js'

const needsPython = { skip: findPython() === undefined && 'no Python 3.11 or newer' }
const SECRET = 'CAPEX-HOLD-88M is active'
const ANSWER = 'Hold confirmed at 88M.'

test('every endpoint a person may call has a view shaped for them', () => {
  const sight = createSight({ rt: {}, pendingScope: () => undefined, memberScope: () => undefined })
  assert.deepEqual(sight.shaped().sort(), allowedEndpoints().sort())
})

test("a member's live text reaches a person only on a thread they can read", () => {
  const room = { id: 'r_deal' }
  const rt = {
    groupOwners: new Map([['s_writer', { botId: 'writer', roomId: room.id }], ['s_chief', { botId: 'chief', roomId: room.id }], ['s_idle', { botId: 'idle', roomId: room.id }]]),
    roomOf: id => (id === room.id ? room : undefined),
  }
  const scopes = { writer: ['Finance'], chief: [] }
  const sight = createSight({ rt, pendingScope: () => undefined, memberScope: (_room, botId) => scopes[botId] })
  const ken = { departments: ['Engineering'] }
  const rin = { departments: ['Finance'] }
  assert.equal(sight.streams({ sessionId: 's_writer' }, ken), false)
  assert.equal(sight.streams({ sessionId: 's_writer' }, rin), true)
  assert.equal(sight.streams({ sessionId: 's_chief' }, ken), true)
  assert.equal(sight.streams({ sessionId: 's_idle' }, rin), false, 'a member with no thread yet')
  assert.equal(sight.streams({ sessionId: room.id }, rin), false, "the channel's own Session")
})

// Haruka sends a Finance-only message from her own window, the Finance member answers it,
// then Ken posts to everyone.
async function financeThread(t) {
  const firm = await firmOf(t)
  const { call, room, ken, relay } = firm
  const prompts = capturePrompts(firm.ctx)
  await call('uomure-audience', { roomId: room.id, departments: ['Finance'] })
  await delivered(firm, room.id, { requestId: 'owner-window-1', content: [{ type: 'text', text: SECRET }] }, 7)
  const running = relay(room.id)
  await firm.answer(await firm.nextTurn(1), ANSWER)
  await running
  assert.equal((await ken.ask('send', { sessionId: room.id, text: 'Ship the build' })).status, 200)
  await delivered(firm, room.id, prompts.at(-1), 8)
  const again = relay(room.id)
  await answerRest(firm, 2)
  await again
  await firm.rt.uomure.settled()
  return firm
}

// Everything a person's window can ask about the channel.
const viewOf = async (person, room) => {
  const value = async (endpoint, payload) => {
    const res = await person.ask(endpoint, payload)
    assert.equal(res.status, 200, endpoint)
    return res.json().value
  }
  return {
    state: await value('state', {}),
    chat: await value('room-chat', { roomId: room.id }),
    rows: await value('group-rows', { roomId: room.id, from: 1, to: 1000 }),
    progress: await value('room-progress', { roomId: room.id }),
    uomure: await value('uomure-room', { roomId: room.id }),
    mentions: await value('session-mentions', { sessionId: room.id, seqs: [7, 8] }),
  }
}

test('Ken sees a Finance thread only as "Finance only", Rin reads it whole, and the owner sees everything', needsPython, async (t) => {
  const { rt, call, room, rin, ken } = await financeThread(t)
  const kens = await viewOf(ken, room)
  assert.doesNotMatch(JSON.stringify(kens), /CAPEX|88M/, 'no word of the Finance thread reaches Ken')
  assert.deepEqual(kens.chat.items.map(item => (item.kind === 'hidden' ? item.scope : item.text)), [['Finance'], 'Ship the build'])
  // A round's rows are the members' lines: the Finance answer, then the answers to Ken.
  assert.deepEqual(kens.rows.rows.map(row => (row.kind === 'hidden' ? row.scope : row.text)), [['Finance'], 'Noted.', 'Noted.'])
  const channel = kens.state.rooms.find(item => item.id === room.id)
  assert.deepEqual(channel.uomure.audience, [])
  assert.ok(!('audiences' in channel.uomure) && !('threads' in channel.uomure))
  const writerLens = kens.uomure.bots.find(bot => bot.role === 'Finance').lens
  assert.ok(writerLens.read.some(line => line.hidden === 'Finance only'), JSON.stringify(writerLens.read))

  const rins = await viewOf(rin, room)
  assert.deepEqual(rins.chat.items.map(item => item.text), [SECRET, 'Ship the build'])
  assert.ok(rins.rows.rows.some(row => row.text === ANSWER))

  assert.ok((await call('group-rows', { roomId: room.id, from: 1, to: 1000 })).rows.some(row => row.text === ANSWER))
  assert.ok((await call('room-chat', { roomId: room.id })).items.some(item => item.text === SECRET))
  assert.deepEqual(rt.roomOf(room.id).uomure.audience, ['Finance'], "Ken's view never changed the owner's choice")
})

test('a person picks only departments they are in: a forged Finance scope is refused at the Gateway and on the Host', needsPython, async (t) => {
  const { rt, call, room, ken, rin } = await firmOf(t)
  const forged = await ken.ask('uomure-audience', { roomId: room.id, departments: ['Finance'] })
  assert.equal(forged.status, 403)
  assert.equal(forged.json().error.code, 'uomure/forbidden')
  await assert.rejects(rt.uomureEndpoint('audience', { roomId: room.id, departments: ['Finance'] }, { remote: true, person: ken }), { code: 'bot/refused' })
  await assert.rejects(rt.uomureEndpoint('limits', { roomId: room.id }, { remote: true, person: ken }), { code: 'bot/refused' })

  assert.equal((await ken.ask('uomure-audience', { roomId: room.id, departments: ['Engineering'] })).status, 200)
  assert.equal((await rin.ask('uomure-audience', { roomId: room.id, departments: ['Finance'] })).status, 200)
  const settings = rt.roomOf(room.id).uomure
  assert.deepEqual(settings.audiences, { [ken.id]: ['Engineering'], [rin.id]: ['Finance'] })
  assert.equal(settings.audience, undefined, "a teammate's choice is never the owner's")
  const kenState = (await ken.ask('state', {})).json().value
  assert.deepEqual(kenState.rooms.find(item => item.id === room.id).uomure.audience, ['Engineering'])
  assert.ok((await call('uomure-room', { roomId: room.id })).bots.length > 0)
})
