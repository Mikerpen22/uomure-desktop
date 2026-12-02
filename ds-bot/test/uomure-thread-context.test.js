// Added for uomure (M4c): a member's context per thread. A member's model request answering
// thread T keeps only the history every reader of T may read (history.js), its compiled
// context only such rows (thread-view.js), and its lines go to the thread of the turn that
// wrote them, never to the thread it was asked about last (threads.js). Ken asks a member
// about what a Finance-only line said: he reads the answer, and no word of the Finance line
// reaches him, his feed, or the member's request. Against the real Host and sidecar.
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { test } from 'node:test'
import { covers } from '../src/host/uomure/audience.js'
import { threadHistory } from '../src/host/uomure/history.js'
import { findPython } from '../src/host/uomure/python.js'
import { threadView } from '../src/host/uomure/thread-view.js'
import { createThreads } from '../src/host/uomure/threads.js'
import { answerRest, capturePrompts, delivered, firmOf, start } from './uomure-host.js'

const needsPython = { skip: findPython() === undefined && 'no Python 3.11 or newer' }
const BONUS = 'The bonus pool is 42M, paid on 20 March'
const FINANCE_WORDS = /42M|20 March/

const turn = (thread, text) => ({ role: 'user', source: { kind: 'bot', role: 'room', exchangeId: `x-${thread}` }, content: [{ type: 'text', text }], thread })
const said = text => ({ role: 'assistant', content: [{ type: 'text', text }] })
const scopes = { everyone: [], finance: ['Finance'] }
const labelOf = message => (message.thread === undefined ? (message.source === undefined ? undefined : null) : { scope: scopes[message.thread] })
const texts = messages => messages.map(message => message.content[0].text)

test("a member's history keeps only the segments every reader of the latest thread may read", () => {
  const history = [
    { role: 'system', content: [{ type: 'text', text: 'You are Writer.' }] },
    turn('finance', 'Finance turn'),
    { role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'read_group_chat', arguments: '{}' }] },
    { role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'Finance lines' }] },
    said('Finance answer'),
    turn('everyone', 'Everyone turn'),
    said('Everyone answer'),
  ]
  // Everyone's thread: the Finance segment, its tool call and result go.
  assert.deepEqual(texts(threadHistory([...history, turn('everyone', 'Ken asks')], labelOf).messages), ['You are Writer.', 'Everyone turn', 'Everyone answer', 'Ken asks'])
  // A Finance thread reads everyone's too.
  const finance = threadHistory([...history, turn('finance', 'Rin asks')], labelOf)
  assert.equal(finance.messages.length, history.length + 1)
  assert.deepEqual(finance.view, { scope: ['Finance'] })
  // A message whose thread is not known (a checkpoint, another member's answer) keeps only
  // its own segment, and drops out of every later request.
  const unknown = { role: 'user', source: { kind: 'compaction' }, content: [{ type: 'text', text: 'Summary of earlier turns' }] }
  assert.deepEqual(texts(threadHistory([...history, unknown], labelOf).messages), ['You are Writer.', 'Summary of earlier turns'])
  assert.deepEqual(threadHistory([...history, unknown], labelOf).view, null)
  assert.deepEqual(texts(threadHistory([...history, unknown, said('ok'), turn('everyone', 'Next')], labelOf).messages), ['You are Writer.', 'Everyone turn', 'Everyone answer', 'Next'])
  // Nothing dropped: the request's own array.
  const plain = [turn('everyone', 'A'), said('B')]
  assert.equal(threadHistory(plain, labelOf).messages, plain)
  assert.equal(covers(['Finance'], []), true)
  assert.equal(covers([], ['Finance']), false)
  assert.equal(covers(['Finance', 'Legal'], ['Finance']), false, 'a Legal reader may not read Finance text')
})

test('a compiled context keeps only rows whose every event the thread may read', () => {
  const compiled = {
    text: '[#G1 t:G1] Ken: Ship the build\n#G3~Finance~ t:G2 Haruka: secret\n#G4 t:G1 Chief: Shipping. #G3~Finance~\n#C2 t:G1 Chief asks to commit\nloose text',
    ids: ['G1', 'G3~Finance~', 'G4', 'C2'],
    about: { G1: { scope: 'org' }, 'G3~Finance~': { scope: 'Finance' }, G4: { scope: 'org' }, C2: { scope: 'org' } },
    kept_out: { private: ['G9~Finance~'], forged: ['G3~Finance~'], commits: ['C2'], folded: 1 },
    included: 4,
    omitted: 1,
  }
  const allowed = id => id === 'G1' || id === 'C2'
  const view = threadView(compiled, allowed)
  assert.deepEqual(view.text.split('\n'), ['[#G1 t:G1] Ken: Ship the build', '#C2 t:G1 Chief asks to commit'])
  assert.deepEqual(view.ids, ['G1', 'C2'])
  assert.deepEqual(Object.keys(view.about), ['G1', 'C2'])
  assert.deepEqual(view.kept_out, { private: ['G9~Finance~'], forged: [], commits: ['C2'], folded: 1 })
  assert.deepEqual([view.included, view.omitted], [2, 3])
})

test('a round answers the thread of the lines it opened with, not an older line from its start', () => {
  const room = { id: 'r', uomure: { threads: { G1: { scope: [] }, G2: { scope: ['Finance'] } } } }
  const threads = createThreads({ settingsOf: known => known.uomure, isOn: () => true })
  // A member's late reply on everyone's thread opens the round; a Finance message logged
  // after it waits for a later round.
  const lines = [
    { seq: 10, botId: 'ann', text: 'The dates are fine.', threadId: 'G1', turn: 'x1' },
    { seq: 11, text: 'Finance only', threadId: 'G2', scope: ['Finance'] },
  ]
  assert.equal(threads.roundThread(room, { startSeq: 10, opening: [10] }, lines), 'G1')
  assert.equal(threads.roundThread(room, { startSeq: 10, opening: [11] }, lines), 'G2')
  assert.equal(threads.roundThread(room, { startSeq: 10, opening: [] }, lines), undefined)
})

test("a member's line goes to the thread of the turn that wrote it, and only while each request since read nothing that thread's readers may not", () => {
  const room = { id: 'r', uomure: { threads: { G1: { scope: [] }, G2: { scope: ['Finance'] } } } }
  const threads = createThreads({ settingsOf: known => known.uomure, isOn: () => true })
  threads.noteRequest(room, 'writer', { exchange: 'x1', threadId: 'G1', scope: [] })
  threads.noteRequest(room, 'writer', { exchange: 'x1', threadId: 'G1', scope: [] })
  assert.deepEqual(threads.placeMember(room, 'writer', 'x1'), { threadId: 'G1', scope: [] })
  // A Finance turn starts before x1's late reply lands: that reply may hold Finance text.
  threads.noteRequest(room, 'writer', { exchange: 'x2', threadId: 'G2', scope: ['Finance'] })
  assert.deepEqual(threads.placeMember(room, 'writer', 'x1'), {}, 'not placed on the thread asked last, nor on its own')
  assert.deepEqual(threads.placeMember(room, 'writer', 'x2'), { threadId: 'G2', scope: ['Finance'] })
  // Everyone's text may follow a Finance turn: its late reply still goes to Finance.
  threads.noteRequest(room, 'writer', { exchange: 'x3', threadId: 'G1', scope: [] })
  assert.deepEqual(threads.placeMember(room, 'writer', 'x2'), { threadId: 'G2', scope: ['Finance'] })
  assert.deepEqual(threads.placeMember(room, 'writer', 'x3'), { threadId: 'G1', scope: [] })
  // A request whose thread is not known places nothing written since.
  threads.noteRequest(room, 'writer', { exchange: undefined, threadId: null, scope: null })
  assert.deepEqual(threads.placeMember(room, 'writer', 'x3'), {})
  assert.deepEqual(threads.placeMember(room, 'writer', undefined), {})
  assert.deepEqual(threads.placeMember(room, 'chief', 'x2'), {}, "another member's turn")
  assert.equal(threads.liveTurn(room, 'writer'), undefined)
  assert.equal(threads.liveScope(room, 'writer'), null)
})

// Ken's live feed through the Gateway, as his window keeps it open.
function feedOf(port, cookie) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method: 'GET', path: '/api/bot/feed', headers: { host: `127.0.0.1:${port}`, cookie } }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { text += chunk })
      resolve({ status: res.statusCode, read: () => text, close: () => res.destroy() })
    })
    req.on('error', reject)
    req.end()
  })
}

test('Ken asks a member about a Finance-only line: he reads its answer, and no Finance word reaches him, his feed or the request for his thread', needsPython, async (t) => {
  const firm = await firmOf(t)
  const { rt, call, room, ken, relay, streamed } = firm
  const prompts = capturePrompts(firm.ctx)
  const feed = await feedOf(firm.port, ken.cookie)
  t.after(() => feed.close())
  assert.equal(feed.status, 200)

  // Haruka tells Finance; the Finance member answers on that thread.
  await call('uomure-audience', { roomId: room.id, departments: ['Finance'] })
  await delivered(firm, room.id, { requestId: 'owner-window-1', content: [{ type: 'text', text: BONUS }] }, 7)
  const finance = relay(room.id)
  await firm.answer(await firm.nextTurn(1), 'Bonus pool noted: 42M on 20 March.')
  await finance

  // Ken asks on everyone's thread; both members answer him.
  assert.equal((await ken.ask('send', { sessionId: room.id, text: 'What is the bonus pool this year?' })).status, 200)
  await delivered(firm, room.id, prompts.at(-1), 8)
  const asked = relay(room.id)
  const kenTurn = await firm.nextTurn(2)
  assert.doesNotMatch(kenTurn.message.content[0].text, FINANCE_WORDS, "the turn uomure built for Ken's thread")
  await firm.answer(kenTurn, 'I have nothing on the bonus pool to share here.')
  await answerRest(firm, 3)
  await asked
  await rt.uomure.settled()

  const writerSession = rt.roomOf(room.id).sessions[rt.roomOf(room.id).members.find(id => id !== rt.roomOf(room.id).admin)]
  const requests = streamed.filter(item => item.sessionId === writerSession)
  assert.match(JSON.stringify(requests[0].messages), FINANCE_WORDS, 'the Finance turn read it')
  assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), FINANCE_WORDS, "the Writer's request for Ken's thread")

  const value = async (endpoint, payload) => (await ken.ask(endpoint, payload)).json().value
  const rows = await value('group-rows', { roomId: room.id, from: 1, to: 1000 })
  const seen = rows.rows.filter(row => row.kind !== 'hidden').map(row => row.text)
  assert.ok(seen.includes('I have nothing on the bonus pool to share here.'), JSON.stringify(rows.rows))
  const everything = JSON.stringify([
    rows,
    await value('state', {}),
    await value('room-chat', { roomId: room.id }),
    await value('room-progress', { roomId: room.id }),
    await value('uomure-room', { roomId: room.id }),
    await value('session-mentions', { sessionId: room.id, seqs: [7, 8] }),
    feed.read(),
  ])
  assert.doesNotMatch(everything, FINANCE_WORDS)
})

test('once a channel has had a department-only line, its members lose the tools and the goal that carry text across threads, with the team off too', needsPython, async (t) => {
  const { rt, call, emit, relay, answer, nextTurn, team, streamed, ctx } = start(t)
  const { room, writer } = await team('Solo')
  await call('uomure-set', { roomId: room.id, on: true })
  await call('uomure-limits', { roomId: room.id, botId: writer, role: 'Finance' })
  rt.roomOf(room.id).goal = { id: 'g1', status: 'drafting', brief: 'Ship the Q4 plan' }
  const tools = [{ name: 'bash' }, { name: 'write' }, { name: 'read_group_chat' }, { name: 'request_commit' }]
  const say = (text, id) => emit(room.id, { type: 'user/message', data: { id, source: { kind: 'user' }, content: [{ type: 'text', text }] } })
  const ask = async (entry) => {
    const listener = ctx.listeners.get('llm/stream').find(item => item.name === 'rewriteRequest')
    await listener({ sessionId: entry.sessionId, messages: [entry.message], tools }, () => streamed.push({ sessionId: entry.sessionId, tools }))
    return streamed.at(-1).tools.map(tool => tool.name)
  }

  await say('Plan the Q4 launch', 'm1')
  const everyone = relay(room.id)
  const first = await nextTurn(1)
  assert.match(first.message.content[0].text, /<group_goal/)
  assert.deepEqual(await ask(first), tools.map(tool => tool.name), 'no department-only line yet')
  await answer(first, 'On it.')
  await answerRest({ nextTurn, answer }, 2)
  await everyone

  await call('uomure-audience', { roomId: room.id, departments: ['Finance'] })
  await say(BONUS, 'm2')
  const finance = relay(room.id)
  const second = await nextTurn(3)
  assert.doesNotMatch(second.message.content[0].text, /<group_goal/)
  assert.deepEqual(await ask(second), ['read_group_chat', 'request_commit'])
  // A model that takes its tools as updates reads them from its Agent, not the request: the
  // others are restricted there, their guidance goes, and a call is refused besides.
  const denied = []
  const agent = {
    id: second.sessionId,
    session: { id: second.sessionId },
    ctx: { tools: { register: () => () => {}, restrict: ({ deny }) => { denied.push(...deny); return () => {} } }, on: () => () => {}, effect: execute => execute() },
  }
  ctx.tools.schemas = () => ['bash', 'write', 'web_fetch', 'read_group_chat'].map(name => ({ name }))
  const assemble = ctx.listeners.get('system-prompt/assemble').find(item => item.name === 'scopeTeamTools')
  const assembled = await assemble({}, { agent }, async () => ({ sections: [{ name: 'tool:bash' }, { name: 'tool:read_group_chat' }], contexts: [], variables: {} }))
  assert.deepEqual(denied.sort(), ['bash', 'write'])
  assert.deepEqual(assembled.sections.map(section => section.name), ['tool:read_group_chat'])
  const refusal = name => ctx.guards.map(check => check({ name, agent: { id: second.sessionId } })).find(reason => reason !== undefined)
  assert.match(refusal('bash'), /closed in this group/)
  assert.match(refusal('list_bots'), /closed in this group/, 'list_bots says what each Bot works on, on any thread')
  assert.equal(refusal('read_group_chat'), undefined)
  await answer(second, 'Noted.')
  await finance
})
