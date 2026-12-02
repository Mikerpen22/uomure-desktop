// Added for uomure (M4b): what each person sees through the Gateway. A thread sent to Finance
// reaches Ken (Engineering) only as a "Finance only" row, in every answer he can ask for: the
// team, the channel's messages, a round's rows, the lens and the @mentions. A member's line
// the Host placed in a thread (M4c) reaches that thread's readers; one it could not place,
// after a Finance line, reaches only Finance. Rin (Finance) reads it whole and the Host
// owner's own window sees everything. A person picks only their own departments, on the Host
// as well as at the Gateway. Against the real Host and sidecar.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allowedEndpoints } from '../src/host/uomure/gateway/allowlist.js'
import { personState } from '../src/host/uomure/gateway/view.js'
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

test("a member's live text reaches a person only on a thread they can read", async () => {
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
  // Once the room has had a Finance line, a request that read only its Everyone thread still
  // streams to Ken; nothing streams before the room's history has been read.
  const sealed = { ...room, uomure: { privateDepartments: ['Finance'] } }
  const read = new Set()
  const after = createSight({
    rt: { ...rt, roomOf: id => (id === room.id ? sealed : undefined) },
    pendingScope: () => undefined,
    memberScope: (_room, botId) => scopes[botId],
    ready: async (known) => { read.add(known.id) },
    checked: known => read.has(known.id),
  })
  assert.equal(after.streams({ sessionId: 's_chief' }, ken), false, 'the history has not been read yet')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(after.streams({ sessionId: 's_chief' }, ken), true)
  assert.equal(after.streams({ sessionId: 's_writer' }, ken), false)
})

// A member's line the Host could not place: written before M4c, or by a turn whose thread
// is not known (no turn id, or a turn that read another thread).
test("an unplaced member's line after a department-only line reaches only that department, a placed one its thread's readers, and hidden rows fold", async () => {
  const room = { id: 'r_deal', uomure: { privateDepartments: ['Finance'] } }
  const lines = [
    { seq: 1, botId: 'chief', who: 'Chief', text: 'Kickoff notes' },
    { seq: 2, who: 'Haruka', text: SECRET, scope: ['Finance'], messageId: 'm2' },
    { seq: 3, botId: 'writer', who: 'Writer', text: ANSWER },
    { seq: 4, botId: 'chief', who: 'Chief', text: 'Noted.', threadId: 'G4' },
    { seq: 5, who: 'Ken', text: 'Ship the build', messageId: 'm5' },
    { seq: 6, botId: 'chief', who: 'Chief', text: 'Build queued.', threadId: 'G5', turn: 'x6' },
    { seq: 7, botId: 'writer', who: 'Writer', text: 'Hold logged.', threadId: 'G2', turn: 'x7', scope: ['Finance'] },
  ]
  const rt = { roomOf: id => (id === room.id ? room : undefined), groupLinesAfter: async () => lines }
  const sight = createSight({ rt, pendingScope: () => undefined, memberScope: () => [] })
  const area = { rooms: new Set([room.id]), roomOf: rt.roomOf }
  // The goal's row carries what the admin member wrote of it.
  const goal = { kind: 'goal', event: 'started', title: 'Wire the 88M hold', time: 6 }
  const rows = { rows: [...lines.map(line => ({ ...(line.botId === undefined ? { kind: 'user' } : { name: line.who }), text: line.text, roomSeq: line.seq })), goal] }
  const seen = async person => (await sight.shape('group-rows', { roomId: room.id }, rows, { person, area })).rows.map(row => (row.kind === 'hidden' ? row.scope : row.text ?? row.title))
  // Haruka's line and the two unplaced lines after it fold into one row.
  assert.deepEqual(await seen({ departments: ['Engineering'] }), ['Kickoff notes', ['Finance'], 'Ship the build', 'Build queued.', ['Finance']])
  assert.deepEqual(await seen({ departments: ['Finance'] }), [...lines.map(line => line.text), goal.title])
})

test("while members may have read Finance, Ken's channel has no goal, only the commits of threads he reads, and an unplaced latest line is its preview's lock", () => {
  const commits = [{ id: 'C1', role: '', threadId: 'G5', scope: [] }, { id: 'C2', role: '', threadId: 'G2', scope: ['Finance'] }, { id: 'C3', role: '' }]
  const room = { id: 'r_deal', name: 'Deal', members: [], preview: ANSWER, goal: { title: 'Close Q3' }, uomure: { privateDepartments: ['Finance'], commits } }
  const channel = (person, last) => personState({ rooms: [room], bots: [] }, { rooms: new Set([room.id]), person, lastLine: () => last }).rooms[0]
  const ken = { id: 'p_ken', departments: ['Engineering'] }
  const kens = channel(ken, { botId: 'writer', text: ANSWER })
  assert.equal(kens.goal, undefined)
  assert.deepEqual(kens.uomure.commits.map(record => record.id), ['C1'])
  assert.equal(kens.preview, 'Finance only')
  assert.ok(!('privateDepartments' in kens.uomure))
  assert.equal(channel(ken, { text: 'Ship the build' }).preview, ANSWER, "a person's latest line is shown")
  assert.equal(channel(ken, { botId: 'chief', text: ANSWER, threadId: 'G5', turn: 'x6' }).preview, ANSWER, "a placed member's line is shown")
  const rins = channel({ id: 'p_rin', departments: ['Finance'] }, { botId: 'writer', text: ANSWER })
  assert.deepEqual([rins.goal, rins.uomure.commits.map(record => record.id), rins.preview], [room.goal, ['C1', 'C2'], ANSWER])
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

test('Ken sees a Finance thread only as "Finance only" and reads the answers to his own message; Rin reads it whole, and the owner sees everything', needsPython, async (t) => {
  const { rt, call, room, rin, ken, streamed } = await financeThread(t)
  const kens = await viewOf(ken, room)
  assert.doesNotMatch(JSON.stringify(kens), /CAPEX|88M/, 'no word of the Finance thread reaches Ken')
  assert.deepEqual(kens.chat.items.map(item => (item.kind === 'hidden' ? item.scope : item.text)), [['Finance'], 'Ship the build'])
  // A round's rows are the members' lines: the Finance answer, then both members' answers to
  // Ken, which read only his thread.
  assert.deepEqual(kens.rows.rows.map(row => (row.kind === 'hidden' ? row.scope : row.text)), [['Finance'], 'Noted.', 'Noted.'])
  const channel = kens.state.rooms.find(item => item.id === room.id)
  assert.deepEqual(channel.uomure.audience, [])
  assert.ok(!('audiences' in channel.uomure) && !('threads' in channel.uomure))
  const writerLens = kens.uomure.bots.find(bot => bot.role === 'Finance').lens
  assert.deepEqual(writerLens.read, ['You: Ship the build'])
  // The Writer's model request for Ken's thread holds nothing of the Finance thread.
  const writerSession = rt.roomOf(room.id).sessions[rt.roomOf(room.id).members.find(id => id !== rt.roomOf(room.id).admin)]
  const kenRequest = streamed.filter(item => item.sessionId === writerSession).at(-1)
  assert.match(JSON.stringify(kenRequest.messages), /Ship the build/)
  assert.doesNotMatch(JSON.stringify(kenRequest.messages), /CAPEX|88M/)

  const rins = await viewOf(rin, room)
  assert.deepEqual(rins.chat.items.map(item => item.text), [SECRET, 'Ship the build'])
  assert.ok(rins.rows.rows.some(row => row.text === ANSWER))

  assert.ok((await call('group-rows', { roomId: room.id, from: 1, to: 1000 })).rows.some(row => row.text === ANSWER))
  assert.ok((await call('room-chat', { roomId: room.id })).items.some(item => item.text === SECRET))
  assert.deepEqual(rt.roomOf(room.id).uomure.audience, ['Finance'], "Ken's view never changed the owner's choice")
})

test("a channel whose saved departments miss a department-only line still keeps members' words from Ken", needsPython, async (t) => {
  const firm = await firmOf(t)
  const { rt, call, room, ken, relay } = firm
  await call('uomure-audience', { roomId: room.id, departments: ['Finance'] })
  await delivered(firm, room.id, { requestId: 'owner-window-1', content: [{ type: 'text', text: SECRET }] }, 7)
  const running = relay(room.id)
  await firm.answer(await firm.nextTurn(1), ANSWER)
  await running
  // As saved before the list existed, or before a crash, and read again from state.json.
  const { privateDepartments: _p, privateFrom: _f, ...saved } = rt.roomOf(room.id).uomure
  rt.roomOf(room.id).uomure = saved
  rt.roomOf(room.id).goal = { title: ANSWER, status: 'active' }
  rt.uomure.reloaded()
  const channel = (await ken.ask('state', {})).json().value.rooms.find(item => item.id === room.id)
  assert.equal(channel.goal, undefined)
  assert.deepEqual(rt.roomOf(room.id).uomure.privateDepartments, ['Finance'])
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
