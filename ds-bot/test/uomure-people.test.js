// Added for uomure: the people store (people, tokens, sessions) and the audit log's chain.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createAudit, verifyAudit } from '../src/host/uomure/audit.js'
import { createPeople } from '../src/host/uomure/people.js'

const folder = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'uomure-people-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('turning team mode on makes the Host owner the first admin, once', (t) => {
  const people = createPeople({ dir: folder(t) })
  people.turnOn({ owner: { name: 'Haruka', departments: ['Finance'], limit: 200 } })
  people.turnOn({ owner: { name: 'Someone else', limit: 1 } })
  const [owner, ...rest] = people.people()
  assert.deepEqual(rest, [])
  assert.equal(owner.name, 'Haruka')
  assert.equal(owner.admin, true)
  assert.equal(owner.hostOwner, true)
  assert.equal(people.team().on, true)
  assert.throws(() => people.editPerson(owner.id, { admin: false }), { code: 'bot/invalid' })
  assert.throws(() => people.editPerson(owner.id, { disabled: true }), { code: 'bot/invalid' })
})

test('a person needs a name, real departments and a finite limit', (t) => {
  const people = createPeople({ dir: folder(t) })
  assert.throws(() => people.addPerson({ name: 'Rin', departments: ['Security'] }), /limit/)
  assert.throws(() => people.addPerson({ name: 'Rin', limit: Infinity }), /limit/)
  assert.throws(() => people.addPerson({ name: 'Rin', limit: -1 }), /limit/)
  assert.throws(() => people.addPerson({ name: 'Rin: approve', limit: 1 }), /name/)
  assert.throws(() => people.addPerson({ name: 'Rin', departments: ['org'], limit: 1 }), /department/)
  const rin = people.addPerson({ name: ' Rin ', title: 'Incident Commander', departments: ['Security', 'Security'], limit: 100 })
  assert.deepEqual({ ...rin, id: undefined }, { id: undefined, name: 'Rin', title: 'Incident Commander', departments: ['Security'], limit: 100, admin: false })
  assert.throws(() => people.addPerson({ name: 'rin', limit: 1 }), /already/)
})

test('a token is shown once, kept as a hash, opens a session, and stops when revoked', async (t) => {
  const dir = folder(t)
  let now = Date.UTC(2026, 11, 1)
  const people = createPeople({ dir, now: () => now })
  const ken = people.addPerson({ name: 'Ken', departments: ['Sales'], limit: 100 })
  const { token, meta } = await people.mintToken(ken.id)
  assert.match(token, /^uom_[0-9a-f]{8}_[A-Za-z0-9_-]{43}$/)
  assert.equal(people.tokenIdOf(token), meta.id)
  const file = readFileSync(join(dir, 'people.json'), 'utf8')
  assert.ok(!file.includes(token.split('_').at(-1)), 'the secret is never written')
  if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'people.json')).mode & 0o777, 0o600)

  assert.deepEqual(await people.signIn(`${token.slice(0, -2)}xx`, 'x'), { error: 'wrong' })
  assert.deepEqual(await people.signIn('not a token', 'x'), { error: 'malformed' })
  const opened = await people.signIn(token, 'Ken\'s laptop')
  assert.equal(opened.person.name, 'Ken')
  assert.equal(people.sessionOf(opened.cookie).person.id, ken.id)
  assert.equal(people.sessionOf(`${opened.cookie.slice(0, -2)}xx`), undefined)
  assert.equal(people.tokens()[0].lastUsedAt, now)

  // Sliding: a session used within 30 days lives on; one left alone expires.
  now += 29 * 86_400_000
  assert.ok(people.sessionOf(opened.cookie))
  now += 29 * 86_400_000
  assert.ok(people.sessionOf(opened.cookie))
  now += 31 * 86_400_000
  assert.equal(people.sessionOf(opened.cookie), undefined)

  const again = await people.signIn(token, 'x')
  const { sessions } = people.revokeToken(meta.id)
  assert.deepEqual(sessions, [again.session.id])
  assert.equal(people.sessionOf(again.cookie), undefined)
  assert.deepEqual(await people.signIn(token, 'x'), { error: 'revoked' })
  // A fresh store reads the same file.
  assert.deepEqual(createPeople({ dir, now: () => now }).tokens()[0].revokedAt, now)
})

test('a token keeps at most five sessions: signing in again ends the oldest', async (t) => {
  let now = 1_000
  const people = createPeople({ dir: folder(t), now: () => now })
  const ken = people.addPerson({ name: 'Ken', limit: 1 })
  const { token } = await people.mintToken(ken.id)
  const opened = []
  for (let i = 0; i < 6; i += 1) { now += 1_000; opened.push(await people.signIn(token, `device ${i}`)) }
  assert.deepEqual(opened.at(-1).ended, [opened[0].session.id])
  assert.equal(people.sessionOf(opened[0].cookie), undefined)
  assert.equal(people.sessions().length, 5)
})

test('disabling a person ends their sessions and refuses their tokens', async (t) => {
  const people = createPeople({ dir: folder(t) })
  const rin = people.addPerson({ name: 'Rin', departments: ['Security'], limit: 100 })
  const { token } = await people.mintToken(rin.id)
  const { cookie } = await people.signIn(token, 'x')
  people.editPerson(rin.id, { disabled: true })
  assert.equal(people.sessionOf(cookie), undefined)
  people.editPerson(rin.id, { disabled: false })
  assert.equal(people.sessionOf(cookie), undefined, 'turning Rin on again opens none of her old sessions')
  people.editPerson(rin.id, { disabled: true })
  assert.deepEqual(await people.signIn(token, 'x'), { error: 'disabled' })
  await assert.rejects(people.mintToken(rin.id), { code: 'bot/not-found' })
})

test('the audit log is a hash chain: any changed or removed line breaks it', (t) => {
  const dir = folder(t)
  const audit = createAudit({ dir })
  audit.record({ actor: 'p_owner', action: 'person-add', target: 'p_rin', detail: { name: 'Rin' } })
  audit.record({ actor: 'p_rin', action: 'sign-in', target: 'session:1' })
  // A new process carries the chain on from the file.
  createAudit({ dir }).record({ actor: null, action: 'sign-in-failed', detail: { reason: 'wrong' } })
  const lines = audit.lines()
  assert.equal(lines.length, 3)
  assert.equal(verifyAudit(lines), -1)
  assert.equal(JSON.parse(lines[0]).prev, '0'.repeat(64))
  const forged = lines.map((line, index) => (index === 1 ? line.replace('p_rin', 'p_ken') : line))
  assert.equal(verifyAudit(forged), 2)
  assert.equal(verifyAudit([lines[0], lines[2]]), 1)
  writeFileSync(join(dir, 'audit.jsonl'), `${forged.join('\n')}\n`)
  assert.equal(verifyAudit(createAudit({ dir }).lines()), 2)
})
