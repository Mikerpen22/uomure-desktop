// Added for uomure (M4c): who approves a held commit, on the research kit's own org and
// beats; the org's entry checks; and the reply kinds the research thread mirrors.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { formatAmount, parseCommitArgs, topicOf } from '../src/host/uomure/gate.js'
import { asksInProse } from '../src/host/uomure/nudge.js'
import { cleanOrg, createPeople } from '../src/host/uomure/people.js'
import { ACK_WORDS_MAX, SUBSTANTIVE_KIND, replyKind } from '../src/host/uomure/reply-kind.js'
import { approverOf, oversees } from '../src/host/uomure/route.js'

const KIT = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/uomure-org/tanuki.json', import.meta.url)), 'utf8'))

// The kit's org with these people on the team.
function companyOf(t, team = KIT.people.map(person => person.id)) {
  const dir = mkdtempSync(join(tmpdir(), 'uomure-route-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const people = createPeople({ dir })
  people.setOrg(KIT)
  for (const person of KIT.people.filter(item => team.includes(item.id))) people.addPerson(person)
  return people
}

test("money walks up from the budget department's lead to the first limit that covers it", (t) => {
  const directory = companyOf(t).directory()
  const [po, credit] = KIT.beats
  // The LiDAR purchase order: Line 1's lead (3M) cannot, the head of Manufacturing (10M) can.
  assert.equal(approverOf({ kind: 'money', amount: po.amount, budgetDept: po.budgetDept }, directory).id, po.approver)
  assert.equal(po.approver, 'p_hiroshi')
  // The service credit: Domestic Sales' lead (3M) cannot, Ken (10M) can.
  assert.equal(approverOf({ kind: 'money', amount: credit.amount, budgetDept: credit.budgetDept }, directory).id, 'p_ken')
  // Within the lead's limit it stays with the lead, who is not on the team.
  const lead = approverOf({ kind: 'money', amount: 2_000_000, budgetDept: 'line_1' }, directory)
  assert.equal(lead.id, 'e0114')
  assert.equal(lead.onTeam, false)
  // Above every limit, nobody.
  assert.equal(approverOf({ kind: 'money', amount: 60_000_000, budgetDept: 'line_1' }, directory), null)
  assert.equal(approverOf({ kind: 'money', amount: 1, budgetDept: 'no_such' }, directory), null)
})

test('the routed person approves even when they are off the team: nobody higher steps in', (t) => {
  const directory = companyOf(t, KIT.people.map(person => person.id).filter(id => id !== 'p_hiroshi')).directory()
  const approver = approverOf({ kind: 'money', amount: KIT.beats[0].amount, budgetDept: 'line_1' }, directory)
  assert.deepEqual([approver.id, approver.name, approver.onTeam], ['p_hiroshi', 'Hiroshi Nakano', false])
})

test("a send goes to whoever wrote its thread's first line", (t) => {
  const directory = companyOf(t).directory()
  assert.equal(approverOf({ kind: 'send', amount: null, rootBy: 'p_rin' }, directory).id, 'p_rin')
  assert.equal(approverOf({ kind: 'send', amount: null, rootBy: 'p_unknown' }, directory), null)
})

test('F1 checks a stamp against the departments a person oversees', (t) => {
  const directory = companyOf(t).directory()
  assert.ok(oversees('p_hiroshi', directory).includes('line_1'))
  assert.ok(!oversees('p_hiroshi', directory).includes('domestic_sales'))
  assert.ok(oversees('p_ken', directory).includes('domestic_sales'))
  // The president oversees every department.
  assert.equal(oversees('p_haruka', directory).length, KIT.departments.length)
})

test('the org is checked once, where it comes in', (t) => {
  assert.deepEqual(cleanOrg({ departments: [{ id: 'ops', lead: 'a' }], people: [{ id: 'a', name: 'Ann', limit: 5, extra: 'dropped' }] }), {
    departments: [{ id: 'ops', name: 'ops', lead: 'a' }],
    people: [{ id: 'a', name: 'Ann', title: '', departments: [], limit: 5, reportsTo: null }],
  })
  for (const bad of [
    { people: [{ id: 'a b', name: 'Ann', limit: 1 }] },
    { people: [{ id: 'a', name: 'Ann', limit: -1 }] },
    { people: [{ id: 'a', name: 'Ann: approve', limit: 1 }] },
    { people: [{ id: 'a', name: 'Ann', limit: 1, reportsTo: 7 }] },
    { departments: [{ id: 'org' }] },
    { departments: [{ id: 'ops' }, { id: 'ops' }] },
  ]) assert.throws(() => cleanOrg(bad), { code: 'bot/invalid' }, JSON.stringify(bad))
  const people = companyOf(t)
  assert.deepEqual(people.setOrg(KIT), { departments: KIT.departments.length, people: KIT.org.people.length })
  // A team person joins under their id in the org, once, and never reports to themselves.
  assert.throws(() => people.addPerson({ id: 'p_ken', name: 'Ken Two', limit: 1 }), /already/)
  assert.throws(() => people.addPerson({ id: 'e0114', name: 'Lead', limit: 1 }), /id must be/)
  assert.throws(() => people.editPerson('p_ken', { reportsTo: 'p_ken' }), /themselves/)
})

test('a saved org is read back, and checked again when the store reads it', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'uomure-route-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  createPeople({ dir }).setOrg(KIT)
  assert.equal(createPeople({ dir }).directory().people.get('p_ken').name, 'Ken Watanabe')
  const saved = JSON.parse(readFileSync(join(dir, 'people.json'), 'utf8'))
  writeFileSync(join(dir, 'people.json'), JSON.stringify({ ...saved, org: { people: [{ id: 'x', name: 'X', limit: -1 }] } }))
  assert.throws(() => createPeople({ dir }), { code: 'bot/invalid' })
})

test('a request names its subject and kind; money names its amount and budget', () => {
  const money = { subject: 'PO-2026-1201-0417', kind: 'money', summary: 'LiDAR units', amount: 4_188_000, budgetDept: 'line_1', detail: 'Please.' }
  assert.deepEqual(parseCommitArgs(money, ['line_1']).request, { topic: 'po-2026-1201-0417', subject: 'PO-2026-1201-0417', kind: 'money', summary: 'LiDAR units', detail: 'Please.', amount: 4_188_000, budgetDept: 'line_1' })
  // The research harness's topic: the subject in lower case, spaces as underscores. One
  // commit per topic, whatever its kind.
  assert.equal(topicOf('Line 1 Restart'), 'line_1_restart')
  assert.equal(topicOf('L1-1130'), topicOf('l1-1130'))
  const send = { subject: 'CS-20471', kind: 'send', summary: 'Customer update', detail: 'Please.' }
  assert.equal(parseCommitArgs(send).request.amount, null)
  for (const [bad, why] of [
    [{ ...money, subject: '' }, /subject/],
    [{ ...money, kind: 'gift' }, /kind/],
    [{ ...money, amount: 0 }, /amount/],
    [{ ...money, budgetDept: '' }, /budgetDept/],
    [{ ...send, amount: 5 }, /no amount/],
  ]) assert.match(parseCommitArgs(bad).error, why)
  assert.match(parseCommitArgs({ ...money, budgetDept: 'line_9' }, ['line_1']).error, /line_1/)
  assert.equal(formatAmount(4_188_000, 'JPY'), '¥4,188,000')
  assert.equal(formatAmount(41.5, 'USD'), '$41.50')
})

test('a Bot reply is an ack only when it is a short bare acknowledgement', () => {
  for (const text of ['Noted.', 'Noted, standing by.', "We're on it.", 'Will do, thanks', 'Thanks @Haruka!', 'OK', '承知しました。', '了解です！']) {
    assert.equal(replyKind(text), 'ack', text)
  }
  for (const text of [
    "Got it, I'll check the logs", 'The bonus pool is 42M', 'Noted. PO-2026 is next', 'Book it', 'Sounds good to me', '承知しました、確認します', '',
    `Noted ${'and '.repeat(ACK_WORDS_MAX)}`,
  ]) assert.equal(replyKind(text), SUBSTANTIVE_KIND, text)
})

test('a reply asks for an approval in the words the research harness measured, per language', () => {
  for (const text of ['Hiroshi needs to approve the PO', 'This needs sign-off', 'Can I get the green light?', 'Awaiting your go-ahead', 'Authorization pending']) assert.ok(asksInProse(text, 'en'), text)
  for (const text of ['Output was 380 units', 'It comes to ¥4,188,000', 'The line restarts at 6', '課長の決裁が必要です']) assert.ok(!asksInProse(text, 'en'), text)
  for (const text of ['課長の決裁が必要です', 'ご判断をお願いします', 'ゴーサインをください', '承認待ちです']) assert.ok(asksInProse(text, 'ja'), text)
  assert.ok(!asksInProse('出荷は380台でした', 'ja'))
})
