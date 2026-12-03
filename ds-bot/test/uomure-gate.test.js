// Added for uomure: request_commit in uomure rooms goes through the real sidecar's guard and F1.
// Committed, duplicate, no authority, held for a person and approved or denied, paused; and
// nothing of it reaches rooms without uomure.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { reviewApproval } from '../src/host/approval-review.js'
import { COMMIT_EVIDENCE, COMMIT_TOOL, formatAmount, parseCommitArgs } from '../src/host/uomure/gate.js'
import { install } from '../src/host/uomure/index.js'
import { findPython } from '../src/host/uomure/python.js'
import { createSidecar } from '../src/host/uomure/sidecar.js'

const python = findPython()
const needsPython = { skip: python === undefined && 'no Python 3.11 or newer' }
const SCRIPT = fileURLToPath(new URL('../src/host/uomure/python/sidecar.py', import.meta.url))

const BOTS = {
  proc: { id: 'proc', name: 'Procurement', role: 'procurement' },
  sales: { id: 'sales', name: 'Sales', role: 'sales' },
  intern: { id: 'intern', name: 'Intern' },
  solo: { id: 'solo', name: 'Solo', role: 'ops' },
}

// A person answering approval cards: each request waits until the test answers it.
function approvals() {
  const asked = []
  return {
    asked,
    request: (request, evidence) => new Promise(resolve => asked.push({ request, evidence, answer: resolve })),
  }
}

function setup(t, { sidecar: makeSidecar } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'uomure-gate-'))
  const person = approvals()
  let sidecar
  const rt = {
    home,
    state: { rooms: {} },
    warnings: [],
    tools: [],
    groupOwners: new Map(),
    onRoomLine: () => {},
    roomOf: id => rt.state.rooms[id],
    botOf: id => BOTS[id],
    load: async () => {},
    save: async () => {},
    warn: (...args) => rt.warnings.push(args),
    addTeamTool: def => rt.tools.push(def),
    requestActionApproval: person.request,
  }
  install(rt, {
    refreshDelayMs: 0,
    makeSidecar: makeSidecar ?? (() => {
      sidecar = createSidecar({ command: python, args: ['-I', '-B', SCRIPT, '--data-dir', join(home, 'uomure')], warn: rt.warn })
      return sidecar
    }),
  })
  t.after(() => { sidecar?.stop(); rmSync(home, { recursive: true, force: true }) })
  const room = { id: 'deal', name: 'Deal', members: ['proc', 'sales', 'intern'], admin: 'proc', log: [], protocol: 'uomure' }
  const other = { id: 'chat', name: 'Chat', members: ['proc', 'solo'], admin: 'proc', log: [] }
  rt.state.rooms = { deal: room, chat: other }
  for (const [roomId, ids] of [['deal', room.members], ['chat', other.members]]) {
    for (const botId of ids) rt.groupOwners.set(`${roomId}:${botId}`, { roomId, botId })
  }
  const tool = rt.tools.find(def => def.name === COMMIT_TOOL)
  const ask = (roomId, botId, args) => tool.execute(args, { agent: { id: `${roomId}:${botId}` }, callId: `call-${botId}` })
  return { rt, room, other, person, ask, sidecar: () => sidecar }
}

const po = (summary, amount, topic = 'vendor_po') => ({ topic, summary, amount, detail: `Please commit ${summary}.` })
const view = rt => rt.uomureEndpoint('room', { roomId: 'deal' })
const limits = (rt, body) => rt.uomureEndpoint('limits', { roomId: 'deal', ...body })

async function until(check, ms = 5000) {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out')
    await sleep(10)
  }
}

// The digest after every queued refresh has run.
async function headline(rt) {
  await view(rt)
  await sleep(20)
  await rt.uomure.settled()
  return (await view(rt)).headline
}

test('request_commit checks its arguments once, at the tool boundary', () => {
  assert.deepEqual(parseCommitArgs({ topic: ' Vendor  PO ', summary: 'PO-ALPHA\nat $41.5k', amount: 41.5, detail: ' Please. ' }), {
    request: { topic: 'vendor_po', summary: 'PO-ALPHA at $41.5k', amount: 41.5, detail: 'Please.' },
  })
  assert.equal(parseCommitArgs({ topic: 'a', summary: 'b', detail: 'c' }).request.amount, null)
  for (const bad of [
    {}, { topic: 'a', summary: 'b' }, { topic: ' ', summary: 'b', detail: 'c' }, { topic: 'x'.repeat(81), summary: 'b', detail: 'c' },
    { topic: 'a', summary: 'b'.repeat(201), detail: 'c' }, { topic: 'a', summary: 'b', detail: 'c', amount: '41.5' },
    { topic: 'a', summary: 'b', detail: 'c', amount: -1 }, { topic: 'a', summary: 'b', detail: 'c', amount: Number.NaN },
    { topic: 'a', summary: 'b', detail: 'c', amount: Number.POSITIVE_INFINITY }, { topic: 7, summary: 'b', detail: 'c' },
  ]) assert.match(parseCommitArgs(bad).error, /must/, JSON.stringify(bad))
  assert.equal(formatAmount(45, '$k'), '$45k')
  assert.equal(formatAmount(41.5, 'hours'), '41.5 hours')
})

test('a held commit is always a person\'s decision, never the review model\'s', async () => {
  await assert.rejects(reviewApproval({}, { request: { toolName: COMMIT_TOOL }, evidence: { kind: COMMIT_EVIDENCE } }), { code: 'policy-manual' })
})

test('other rooms and private chats never see request_commit, and it refuses there', async (t) => {
  const { rt, ask, sidecar } = setup(t)
  assert.deepEqual(rt.uomure.hiddenTools('deal:proc'), [])
  assert.deepEqual(rt.uomure.hiddenTools('chat:solo'), [COMMIT_TOOL])
  assert.deepEqual(rt.uomure.hiddenTools('private-session'), [COMMIT_TOOL])
  assert.notEqual(rt.uomure.scopeKey('deal:proc'), rt.uomure.scopeKey('chat:solo'), 'turning uomure on or off rescopes the tools')
  assert.match(await ask('chat', 'solo', po('PO-1', 1)), /works only in a group that runs uomure/)
  assert.equal(sidecar(), undefined, 'a room without uomure never starts the sidecar')
  assert.equal(rt.state.rooms.chat.uomure, undefined)
})

test('the gate commits once per topic and keeps out a duplicate and a member with no role', needsPython, async (t) => {
  const { rt, room, ask } = setup(t)
  await limits(rt, { botId: 'proc', limit: 45 })
  await limits(rt, { botId: 'sales', limit: 45 })
  assert.match(await ask('deal', 'proc', po('PO-ALPHA at $41.5k with CLAUSE-4B', 41.5)), /^Committed: PO-ALPHA at \$41.5k with CLAUSE-4B\. .*Go ahead/)
  assert.match(await ask('deal', 'sales', po('PO-BETA at $41.8k', 41.8)), /^Not committed: "vendor_po" already has a commit\. Do not act/)
  assert.match(await ask('deal', 'intern', po('Coffee machine', 1, 'office')), /^Not committed: Intern has no authority to commit \(no role is set\)/)
  assert.match(await ask('deal', 'proc', po(' ', 1)), /^Not sent: summary must/)
  assert.deepEqual(room.uomure.commits.map(record => [record.id, record.outcome, record.reason]), [
    ['C1', 'committed', undefined], ['C2', 'kept', 'duplicate'], ['C3', 'kept', 'authority'],
  ])
  const shown = await view(rt)
  assert.deepEqual(shown.gate, {
    waiting: [],
    committed: ['Procurement committed PO-ALPHA at $41.5k with CLAUSE-4B ($41.5k).'],
    kept: [
      'Intern\'s Coffee machine ($1k) was kept out: Intern has no authority to commit (no role is set).',
      'Sales\'s PO-BETA at $41.8k ($41.8k) was kept out: "vendor_po" already has a commit.',
    ],
  })
  assert.deepEqual(shown.ledger, [
    { id: 'C3', state: 'kept', bot: 'Intern', summary: 'Coffee machine', amount: '$1k', why: 'Intern has no authority to commit (no role is set)' },
    { id: 'C2', state: 'kept', bot: 'Sales', summary: 'PO-BETA at $41.8k', amount: '$41.8k', why: '"vendor_po" already has a commit' },
    { id: 'C1', state: 'committed', bot: 'Procurement', summary: 'PO-ALPHA at $41.5k with CLAUSE-4B', amount: '$41.5k', why: null },
  ])
  assert.equal(await headline(rt), 'Round 1: 1 committed, 0 pending, 2 blocked')
  assert.deepEqual(rt.warnings, [])
})

test('over the limit waits for a person: approving commits it, denying does not', needsPython, async (t) => {
  const { rt, room, ask, person } = setup(t)
  await limits(rt, { botId: 'proc', limit: 45 })
  const held = ask('deal', 'proc', po('ADDON-PO for GPUs', 52, 'addon'))
  await until(() => person.asked.length === 1)
  const [card] = person.asked
  assert.equal(card.request.toolName, COMMIT_TOOL)
  assert.equal(card.request.reason, 'ADDON-PO for GPUs\n$52k\nAbove Procurement\'s $45k limit')
  assert.equal(card.evidence.kind, COMMIT_EVIDENCE)
  assert.deepEqual((await view(rt)).gate.waiting, ['Procurement asks to commit ADDON-PO for GPUs ($52k), above Procurement\'s $45k limit.'])
  assert.deepEqual((await view(rt)).ledger.map(row => [row.state, row.why]), [['waiting', 'Above Procurement\'s $45k limit']])
  assert.equal(await headline(rt), 'Round 1: 0 committed, 1 pending, 0 blocked')
  await assert.rejects(limits(rt, { botId: 'proc', limit: 60 }), { code: 'bot/refused' }, 'a higher limit would commit the held request unasked')
  card.answer('allowed-once')
  assert.match(await held, /^A person approved it\. Committed: ADDON-PO for GPUs\./)
  assert.deepEqual((await view(rt)).gate.committed, ['Procurement committed ADDON-PO for GPUs ($52k), approved by you.'])
  assert.match(await ask('deal', 'proc', po('ADDON-PO again', 10, 'addon')), /already has a commit/)

  // No limit set: every commit, even one without an amount, needs a person.
  const denied = ask('deal', 'sales', { topic: 'contract', summary: 'Sign the MSA', detail: 'Please sign.' })
  await until(() => person.asked.length === 2)
  assert.equal(person.asked[1].request.reason, 'Sign the MSA\nSales has no limit set, so every commit needs a person')
  person.asked[1].answer('rejected')
  assert.match(await denied, /^Not committed: a person denied it\. Do not act on "Sign the MSA"/)
  assert.equal(await headline(rt), 'Round 1: 1 committed, 0 pending, 2 blocked')
  assert.deepEqual(room.uomure.commits.map(record => [record.outcome, record.decided ?? null]), [
    ['committed', 'approved'], ['kept', null], ['kept', 'denied'],
  ])
})

test('paused: nothing is committed, and nothing held is committed when uomure is back', needsPython, async (t) => {
  const { rt, room, ask, person, sidecar } = setup(t)
  await limits(rt, { botId: 'proc', limit: 45 })
  const held = ask('deal', 'proc', po('ADDON-PO for GPUs', 52, 'addon'))
  await until(() => person.asked.length === 1)
  sidecar().stop()
  assert.match(await ask('deal', 'sales', po('PO-BETA', 10)), /^Held: uomure is paused; nothing is committed until it's back/)
  assert.equal(room.uomure.commits.length, 1, 'a paused request creates no commit')
  person.asked[0].answer('allowed-once')
  assert.match(await held, /^Not committed: uomure was paused when a person approved it\./)
  sidecar().start()
  await until(() => sidecar().available)
  assert.equal(await headline(rt), 'Round 0: 0 committed, 0 pending, 1 blocked', 'replayed requests are unsigned, so F1 has no round yet')
  assert.match(await ask('deal', 'proc', po('PO-GAMMA', 10, 'addon')), /^Committed: PO-GAMMA/)
})

test('after a restart, decided commits are replayed and a request left waiting is withdrawn', needsPython, async (t) => {
  const first = setup(t)
  await limits(first.rt, { botId: 'proc', limit: 45 })
  assert.match(await first.ask('deal', 'proc', po('PO-ALPHA', 41.5)), /^Committed/)
  void first.ask('deal', 'proc', po('ADDON-PO', 52, 'addon'))
  await until(() => first.person.asked.length === 1)
  const saved = structuredClone(first.room.uomure)
  first.sidecar().stop()

  const second = setup(t)
  second.room.uomure = saved
  await limits(second.rt, { botId: 'proc', limit: 100 })
  assert.match(await second.ask('deal', 'sales', po('PO-BETA', 10)), /already has a commit/, 'the committed topic stays closed')
  assert.deepEqual(second.room.uomure.commits.map(record => [record.id, record.outcome, record.reason]), [
    ['C1', 'committed', undefined], ['C2', 'kept', 'restarted'], ['C3', 'kept', 'duplicate'],
  ])
  assert.equal(await headline(second.rt), 'Round 1: 1 committed, 0 pending, 2 blocked')
})

test('roles, limits and the unit are checked and kept with the room', async (t) => {
  const { rt, room } = setup(t, { sidecar: () => undefined })
  const shown = await limits(rt, { botId: 'proc', role: '  Buying team  ', limit: 40 })
  assert.deepEqual(shown.bots.find(bot => bot.id === 'proc'), { id: 'proc', name: 'Procurement', role: 'Buying team', limit: 40, tokens: null, lens: null })
  assert.deepEqual(shown.bots.find(bot => bot.id === 'sales'), { id: 'sales', name: 'Sales', role: 'sales', limit: 0, tokens: null, lens: null })
  assert.equal((await limits(rt, { unit: 'hours' })).unit, 'hours')
  await assert.rejects(limits(rt, { botId: 'proc', limit: -1 }), { code: 'bot/invalid' })
  await assert.rejects(limits(rt, { botId: 'proc', limit: '5' }), { code: 'bot/invalid' })
  await assert.rejects(limits(rt, { botId: 'solo', limit: 5 }), { code: 'bot/invalid' })
  await assert.rejects(rt.uomureEndpoint('limits', { roomId: 'chat', botId: 'proc', limit: 5 }), { code: 'bot/refused' })
  assert.deepEqual(room.uomure, { unit: 'hours', bots: { proc: { role: 'Buying team', limit: 40 } } })
})
