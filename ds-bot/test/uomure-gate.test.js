// Added for uomure: request_commit in uomure rooms goes through the real sidecar's guard and F1.
// Committed, duplicate, no authority, held for its approver and approved or denied from the
// chat, paused, a restart; and nothing of it reaches rooms without uomure. Without a team, the
// one user approves; team routing is in uomure-approvals.test.js.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { verifyAudit } from '../src/host/uomure/audit.js'
import { COMMIT_TOOL } from '../src/host/uomure/gate.js'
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

// DS Bot's own approval cards: a commit never asks through them.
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

const po = (summary, amount, subject = 'vendor_po') => ({ subject, kind: 'money', summary, amount, budgetDept: 'procurement', detail: `Please commit ${summary}.` })
const view = rt => rt.uomureEndpoint('room', { roomId: 'deal' })
const stamp = (rt, commitId, approve) => rt.uomureEndpoint('stamp', { roomId: 'deal', commitId, approve })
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

test('the gate commits once per subject and keeps out a duplicate and a member with no role', needsPython, async (t) => {
  const { rt, room, ask } = setup(t)
  await limits(rt, { botId: 'proc', limit: 45_000 })
  await limits(rt, { botId: 'sales', limit: 45_000 })
  assert.match(await ask('deal', 'proc', po('PO-ALPHA with CLAUSE-4B', 41_500)), /^Committed: PO-ALPHA with CLAUSE-4B\. .*Go ahead/)
  assert.match(await ask('deal', 'sales', po('PO-BETA', 41_800)), /^Not committed: "vendor_po" already has a commit\. Do not act/)
  assert.match(await ask('deal', 'intern', po('Coffee machine', 1, 'office')), /^Not committed: Intern has no authority to commit \(no role is set\)/)
  assert.match(await ask('deal', 'proc', po(' ', 1)), /^Not filed: summary must/)
  assert.deepEqual(room.uomure.commits.map(record => [record.id, record.outcome, record.reason]), [
    ['C1', 'committed', undefined], ['C2', 'kept', 'duplicate'], ['C3', 'kept', 'authority'],
  ])
  const shown = await view(rt)
  assert.deepEqual(shown.gate, {
    waiting: [],
    committed: ['Procurement committed PO-ALPHA with CLAUSE-4B (¥41,500).'],
    kept: [
      'Intern\'s Coffee machine (¥1) was kept out: Intern has no authority to commit (no role is set).',
      'Sales\'s PO-BETA (¥41,800) was kept out: "vendor_po" already has a commit.',
    ],
  })
  assert.equal(await headline(rt), 'Round 1: 1 committed, 0 pending, 2 blocked')
  assert.deepEqual(rt.warnings, [])
})

test('over the limit waits on its approver in the chat: approving commits it, denying does not', needsPython, async (t) => {
  const { rt, room, ask, person } = setup(t)
  await limits(rt, { botId: 'proc', limit: 45_000 })
  // The Bot hears at once that it is held, and its turn goes on.
  assert.match(await ask('deal', 'proc', po('ADDON-PO for GPUs', 52_000, 'addon')), /^Held for a person: above Procurement's ¥45,000 limit\. It waits on User\. Nothing is committed/)
  const shown = await view(rt)
  assert.deepEqual(shown.gate.waiting, ['Procurement asks to commit ADDON-PO for GPUs (¥52,000). Waiting on User.'])
  assert.deepEqual(shown.approvals, [{ id: 'C1', bot: 'proc', summary: 'ADDON-PO for GPUs', amount: '¥52,000', state: 'held', waiting: 'Waiting on User', mine: true }])
  assert.equal(await headline(rt), 'Round 1: 0 committed, 1 pending, 0 blocked')
  await assert.rejects(limits(rt, { botId: 'proc', limit: 60_000 }), { code: 'bot/refused' }, 'a higher limit would commit the held request unasked')
  const approved = await stamp(rt, 'C1', true)
  assert.deepEqual(approved.gate.committed, ['Procurement committed ADDON-PO for GPUs (¥52,000), approved by User.'])
  assert.deepEqual(approved.approvals.map(card => [card.state, card.decidedBy, typeof card.decidedAt]), [['approved', 'User', 'number']])
  await assert.rejects(stamp(rt, 'C1', true), /already decided/)
  assert.match(await ask('deal', 'proc', po('ADDON-PO again', 10, 'addon')), /already has a commit/)

  // No limit set: every commit, even a send with no amount, needs a person.
  assert.match(await ask('deal', 'sales', { subject: 'MSA-7', kind: 'send', summary: 'Sign the MSA', detail: 'Please sign.' }), /^Held for a person: .*It waits on User\./)
  await stamp(rt, 'C3', false)
  assert.equal(await headline(rt), 'Round 1: 1 committed, 0 pending, 2 blocked')
  assert.deepEqual(room.uomure.commits.map(record => [record.outcome, record.decided ?? null, record.decidedBy ?? null]), [
    ['committed', 'approved', 'user'], ['kept', null, null], ['kept', 'denied', 'user'],
  ])
  assert.equal(person.asked.length, 0, "a commit never becomes one of DS Bot's own approval cards")
  // Each decision is on the audit chain.
  const audit = readFileSync(join(rt.home, 'uomure', 'audit.jsonl'), 'utf8').split('\n').filter(Boolean)
  assert.deepEqual(audit.map(line => JSON.parse(line).action), ['commit-approve', 'commit-deny'])
  assert.equal(verifyAudit(audit), -1)
})

test('paused: nothing is committed, and a held request still waits when uomure is back', needsPython, async (t) => {
  const { rt, room, ask, sidecar } = setup(t)
  await limits(rt, { botId: 'proc', limit: 45_000 })
  assert.match(await ask('deal', 'proc', po('ADDON-PO for GPUs', 52_000, 'addon')), /^Held/)
  sidecar().stop()
  assert.match(await ask('deal', 'sales', po('PO-BETA', 10)), /^Held: uomure is paused; nothing is committed until it's back/)
  assert.equal(room.uomure.commits.length, 1, 'a paused request creates no commit')
  await assert.rejects(stamp(rt, 'C1', true), { code: 'uomure/paused' })
  assert.equal(room.uomure.commits[0].outcome, 'held', 'a stamp that could not be sent leaves it waiting')
  sidecar().start()
  await until(() => sidecar().available)
  assert.equal((await stamp(rt, 'C1', true)).gate.committed.length, 1)
  assert.match(await ask('deal', 'proc', po('PO-GAMMA', 10, 'addon')), /already has a commit/)
})

test('after a restart, decisions and who made them are replayed, and a held request still waits', needsPython, async (t) => {
  const first = setup(t)
  await limits(first.rt, { botId: 'proc', limit: 45_000 })
  assert.match(await first.ask('deal', 'proc', po('PO-ALPHA', 41_500)), /^Committed/)
  assert.match(await first.ask('deal', 'proc', po('ADDON-PO', 52_000, 'addon')), /^Held/)
  assert.match(await first.ask('deal', 'proc', po('RACK-PO', 60_000, 'rack')), /^Held/)
  await stamp(first.rt, 'C3', true)
  const saved = structuredClone(first.room.uomure)
  first.sidecar().stop()

  const second = setup(t)
  second.room.uomure = saved
  assert.deepEqual((await view(second.rt)).approvals.map(card => [card.id, card.state, card.decidedBy ?? null]), [['C2', 'held', null], ['C3', 'approved', 'User']])
  assert.match(await second.ask('deal', 'sales', po('PO-BETA', 10)), /already has a commit/, 'the committed subject stays closed')
  assert.match(await second.ask('deal', 'sales', po('RACK-PO again', 10, 'rack')), /already has a commit/, 'so does the approved one')
  await stamp(second.rt, 'C2', true)
  assert.deepEqual(second.room.uomure.commits.map(record => [record.id, record.outcome, record.decidedBy ?? null]), [
    ['C1', 'committed', null], ['C2', 'committed', 'user'], ['C3', 'committed', 'user'], ['C4', 'kept', null], ['C5', 'kept', null],
  ])
})

test('roles and limits are checked and kept with the room, in the company currency', async (t) => {
  const { rt, room } = setup(t, { sidecar: () => undefined })
  const shown = await limits(rt, { botId: 'proc', role: '  Buying team  ', limit: 40 })
  assert.equal(shown.currency, 'JPY')
  assert.deepEqual(shown.bots.find(bot => bot.id === 'proc'), { id: 'proc', name: 'Procurement', role: 'Buying team', limit: 40, tokens: null, prose: 0, lens: null })
  assert.deepEqual(shown.bots.find(bot => bot.id === 'sales'), { id: 'sales', name: 'Sales', role: 'sales', limit: 0, tokens: null, prose: 0, lens: null })
  await assert.rejects(limits(rt, { botId: 'proc', limit: -1 }), { code: 'bot/invalid' })
  await assert.rejects(limits(rt, { botId: 'proc', limit: '5' }), { code: 'bot/invalid' })
  await assert.rejects(limits(rt, { botId: 'solo', limit: 5 }), { code: 'bot/invalid' })
  await assert.rejects(rt.uomureEndpoint('limits', { roomId: 'chat', botId: 'proc', limit: 5 }), { code: 'bot/refused' })
  assert.deepEqual(room.uomure, { bots: { proc: { role: 'Buying team', limit: 40 } } })
})
