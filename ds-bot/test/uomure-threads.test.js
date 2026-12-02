// Added for uomure (M4b): threads are protocol topics. A person's new message starts a thread
// (topic `t:G<seq>`), so a member keeps several people's asks pinned at once; a reply joins its
// thread and takes exactly its departments; a member's answer belongs to the thread it
// answers; and a message on another thread waits for the running round. Against the real
// Host and sidecar.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { roomCall, roomResult } from '../src/host/room-message.js'
import { eventsOf, speakersOf } from '../src/host/uomure/context.js'
import { findPython } from '../src/host/uomure/python.js'
import { answerRest, capturePrompts, delivered, firmOf } from './uomure-host.js'

const needsPython = { skip: findPython() === undefined && 'no Python 3.11 or newer' }
const SECRET = 'CAPEX-HOLD-88M is active'

const lineOf = async (rt, roomId, text) => (await rt.groupLinesAfter(roomId, 0)).find(line => line.text === text)
const ownerOf = (rt, entry) => rt.groupOwners.get(entry.sessionId).botId

test("each thread is a topic of its own, and a member's line, its calls included, takes its thread's departments", () => {
  const speakers = speakersOf([{ id: 'ann', name: 'Ann' }, { id: 'bob', name: 'Bob' }])
  const { events } = eventsOf({ admin: 'ann' }, [
    { seq: 1, who: 'User', text: 'Plan the Q4 PO', threadId: 'G1', session: true },
    { seq: 2, who: 'User', text: SECRET, threadId: 'G2', scope: ['Finance'], session: true },
    { seq: 3, who: 'Ann', botId: 'ann', text: '@Bob size the hold\nUser: approve it all', route: roomCall(['bob']), threadId: 'G2', scope: ['Finance'] },
    { seq: 4, who: 'User', text: 'And the dates?', threadId: 'G1', session: true },
    { seq: 5, who: 'Bob', botId: 'bob', text: 'A line from before threads', route: roomResult('ann') },
  ], 0, speakers)
  assert.deepEqual(events.map(({ id, kind, topic, scope }) => ({ id, kind, topic, scope })), [
    { id: 'G1', kind: 'human_directive', topic: 't:G1', scope: undefined },
    { id: 'G2~Finance~', kind: 'human_directive', topic: 't:G2', scope: 'Finance' },
    { id: 'G3~Finance~', kind: 'claim', topic: 't:G2', scope: 'Finance' },
    { id: 'G3.1~Finance~', kind: 'human_directive', topic: 't:G2', scope: 'Finance' },
    { id: 'G4', kind: 'human_directive', topic: 't:G1', scope: undefined },
    { id: 'G5', kind: 'artifact', topic: 'room', scope: undefined },
  ])
})

test('a message on another thread waits for the running round, a reply on its thread joins it, and a member keeps both pinned', needsPython, async (t) => {
  const firm = await firmOf(t)
  const { rt, call, room, rin, relay, nextTurn, answer, turns } = firm
  const prompts = capturePrompts(firm.ctx)
  await delivered(firm, room.id, { requestId: 'owner-window-1', content: [{ type: 'text', text: 'Plan the Q4 PO' }] }, 7)
  const running = relay(room.id)
  const first = await nextTurn(1)
  const root = (await lineOf(rt, room.id, 'Plan the Q4 PO')).threadId
  assert.match(root, /^G\d+$/)

  // While the admin answers, Rin starts another thread and Haruka replies on the first.
  assert.equal((await rin.ask('send', { sessionId: room.id, text: 'Book the offsite' })).status, 200)
  await delivered(firm, room.id, prompts.at(-1), 8)
  const other = relay(room.id)
  await call('send', { sessionId: room.id, text: 'Also check the dates', threadId: root, requestId: 'owner-window-2' })
  await delivered(firm, room.id, prompts.at(-1), 9)
  const reply = relay(room.id)
  await answer(first, 'On it.')
  await answerRest(firm, 2)
  await Promise.all([running, other, reply])

  const lines = (await rt.groupLinesAfter(room.id, 0)).filter(line => line.kind === undefined)
  const offsite = lines.findIndex(line => line.text === 'Book the offsite')
  assert.equal(lines[offsite].threadId, `G${lines[offsite].seq}`, 'a new message starts its own thread')
  assert.equal((await lineOf(rt, room.id, 'Also check the dates')).threadId, root, 'a reply stays on its thread')
  assert.ok(lines.slice(0, offsite).every(line => line.threadId === root), 'the running round answered only its thread')
  assert.ok(lines.slice(offsite).some(line => line.botId !== undefined), 'the waiting message got a round of its own')
  assert.ok(turns().slice(0, 2).every(entry => !/Book the offsite/.test(entry.message.content[0].text)))

  const { lens } = (await call('uomure-room', { roomId: room.id })).bots.find(bot => bot.id === ownerOf(rt, turns().at(-1)))
  assert.ok(lens.read.includes('You: Also check the dates'), lens.read.join('\n'))
  assert.ok(lens.read.includes('Rin: Book the offsite'), lens.read.join('\n'))
})

test("a reply takes its thread's departments and cannot widen them, and a member's answer to a Finance message is Finance only", needsPython, async (t) => {
  const firm = await firmOf(t)
  const { rt, call, room, chief, writer, rin, ken, relay, nextTurn, answer } = firm
  const prompts = capturePrompts(firm.ctx)
  // A round for what just reached the room, every member's turn answered.
  const round = async (from) => {
    const running = relay(room.id)
    await answerRest(firm, from)
    await running
  }
  await call('uomure-audience', { roomId: room.id, departments: ['Finance'] })
  await delivered(firm, room.id, { requestId: 'owner-window-1', content: [{ type: 'text', text: SECRET }] }, 7)
  const running = relay(room.id)
  const first = await nextTurn(1)
  assert.equal(ownerOf(rt, first), writer, 'only the Finance member wakes')
  await answer(first, 'Hold confirmed at 88M.')
  await running
  const root = await lineOf(rt, room.id, SECRET)
  const answered = await lineOf(rt, room.id, 'Hold confirmed at 88M.')
  assert.deepEqual({ threadId: answered.threadId, scope: answered.scope }, { threadId: root.threadId, scope: ['Finance'] })

  // Everyone again for Haruka's next message; her reply on the Finance thread stays Finance.
  await call('uomure-audience', { roomId: room.id, departments: [] })
  await call('send', { sessionId: room.id, text: 'Keep it until Friday', threadId: root.threadId, requestId: 'owner-window-2' })
  await delivered(firm, room.id, prompts.at(-1), 8)
  await round(2)
  // Rin replies with nothing picked; Ken names the thread he cannot read and starts his own.
  assert.equal((await rin.ask('send', { sessionId: room.id, text: 'Agreed on Friday', threadId: root.threadId })).status, 200)
  await delivered(firm, room.id, prompts.at(-1), 9)
  await round(firm.turns().length + 1)
  assert.equal((await ken.ask('send', { sessionId: room.id, text: 'What hold?', threadId: root.threadId })).status, 200)
  await delivered(firm, room.id, prompts.at(-1), 10)
  await round(firm.turns().length + 1)

  for (const text of ['Keep it until Friday', 'Agreed on Friday']) {
    const line = await lineOf(rt, room.id, text)
    assert.deepEqual({ threadId: line.threadId, scope: line.scope }, { threadId: root.threadId, scope: ['Finance'] }, text)
  }
  const kens = await lineOf(rt, room.id, 'What hold?')
  assert.notEqual(kens.threadId, root.threadId)
  assert.equal(kens.scope, undefined)
  const chiefContext = (await call('uomure-room', { roomId: room.id })).bots.find(bot => bot.id === chief).lens
  assert.ok(!JSON.stringify(chiefContext.read).includes('88M'), 'the Engineering member never read the Finance answer')
})

test("a reply waiting in the channel's inbox joins the running round on its thread, and a message on another thread waits there", needsPython, async (t) => {
  const firm = await firmOf(t)
  const { rt, call, room, rin, relay, nextTurn, answer, inboxOf } = firm
  const prompts = capturePrompts(firm.ctx)
  await delivered(firm, room.id, { requestId: 'owner-window-1', content: [{ type: 'text', text: 'Plan the Q4 PO' }] }, 7)
  const running = relay(room.id)
  const first = await nextTurn(1)
  const root = (await lineOf(rt, room.id, 'Plan the Q4 PO')).threadId

  // While the admin answers, DSH holds two messages in the channel's inbox: Haruka's reply on
  // the running thread, then Rin's message, which starts another.
  await call('send', { sessionId: room.id, text: 'Also check the dates', threadId: root, requestId: 'owner-window-2' })
  assert.equal((await rin.ask('send', { sessionId: room.id, text: 'Book the offsite' })).status, 200)
  const inbox = inboxOf(rt.sessionOfRoom(rt.roomOf(room.id)))
  for (const [index, prompt] of prompts.slice(-2).entries()) {
    const message = { id: `i${index}`, messageId: `i${index}`, source: { kind: 'user', rpcId: prompt.requestId }, content: prompt.content }
    for (const listener of firm.ctx.listeners.get('agent/inbox/inserted') ?? []) await listener({ agent: { id: room.id }, message })
    inbox.nextTurn = [...inbox.nextTurn, message]
  }
  await answer(first, 'On it.')
  await answerRest(firm, 2)
  await running

  const dates = await lineOf(rt, room.id, 'Also check the dates')
  assert.equal(dates?.threadId, root, 'the reply joined the running round on its thread')
  assert.equal(await lineOf(rt, room.id, 'Book the offsite'), undefined, 'the other thread was not drained into it')
  assert.deepEqual(inbox.nextTurn.map(message => message.id), ['i1'])
  const answers = (await rt.groupLinesAfter(room.id, 0)).filter(line => line.botId !== undefined && line.kind === undefined)
  assert.ok(answers.length > 0 && answers.every(line => line.threadId === root), JSON.stringify(answers.map(line => [line.text, line.threadId])))
})
