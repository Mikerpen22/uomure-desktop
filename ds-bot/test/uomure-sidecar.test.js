// Added for uomure: the sidecar supervisor restarts the sidecar, and fails closed while it is down.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createSidecar } from '../src/host/uomure/sidecar.js'

// A stand-in sidecar: answers every call with its method, exits on `crash`, never answers `hang`,
// and with FAKE_REFUSE set exits the way the real one does for a changed protocol file.
const FAKE = `
if (process.env.FAKE_REFUSE) process.exit(3)
const rl = require('node:readline').createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (method === 'crash') process.exit(1)
  if (method === 'hang') return
  if (method === 'fail') return process.stdout.write(JSON.stringify({ id, ok: false, error: { code: 'bad_request', message: 'no' } }) + '\\n')
  process.stdout.write(JSON.stringify({ id, ok: true, result: { method, params, pid: process.pid } }) + '\\n')
})
`

const FAST = { firstDelayMs: 20, maxDelayMs: 80, callTimeoutMs: 400 }

function fake(env = {}, options = FAST) {
  const warnings = []
  const sidecar = createSidecar({
    command: process.execPath,
    args: ['-e', FAKE],
    env: { ...process.env, ...env },
    warn: (...args) => warnings.push(args),
    options,
  })
  const statuses = []
  sidecar.onStatus(status => statuses.push(status))
  return { sidecar, statuses, warnings }
}

async function until(check, ms = 5000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await sleep(10)
  }
}

test('the sidecar becomes live after hello and answers calls', async (t) => {
  const { sidecar, statuses } = fake()
  t.after(() => sidecar.stop())
  assert.equal(sidecar.available, false)
  sidecar.start()
  await until(() => sidecar.available)
  assert.deepEqual(statuses, ['starting', 'live'])
  assert.equal(sidecar.hello.method, 'hello')
  const result = await sidecar.call('digest', { room: 'r' })
  assert.deepEqual([result.method, result.params], ['digest', { room: 'r' }])
  await assert.rejects(sidecar.call('fail', {}), { code: 'uomure/bad_request', message: 'no' })
})

test('a stopped sidecar fails closed, then restarts with backoff', async (t) => {
  const { sidecar, statuses } = fake()
  t.after(() => sidecar.stop())
  sidecar.start()
  await until(() => sidecar.available)
  const first = (await sidecar.call('hello', {})).pid
  await assert.rejects(sidecar.call('crash', {}), { code: 'uomure/paused' })
  assert.equal(sidecar.available, false)
  await assert.rejects(sidecar.call('digest', {}), { code: 'uomure/paused' }, 'no answer while it is down')
  await until(() => sidecar.available)
  assert.notEqual((await sidecar.call('hello', {})).pid, first)
  assert.deepEqual(statuses, ['starting', 'live', 'down', 'starting', 'live'])
})

test('a sidecar that stops answering is killed and restarted', async (t) => {
  const { sidecar } = fake()
  t.after(() => sidecar.stop())
  sidecar.start()
  await until(() => sidecar.available)
  await assert.rejects(sidecar.call('hang', {}), { code: 'uomure/timeout' })
  await until(() => sidecar.status !== 'live')
  await until(() => sidecar.available)
})

test('a sidecar that refuses its protocol file is not restarted', async (t) => {
  const { sidecar, statuses } = fake({ FAKE_REFUSE: '1' })
  t.after(() => sidecar.stop())
  sidecar.start()
  await until(() => sidecar.status === 'refused')
  await sleep(150)
  assert.deepEqual(statuses, ['starting', 'refused'])
  await assert.rejects(sidecar.call('digest', {}), { code: 'uomure/paused' })
})

test('stop ends the sidecar without a restart', async () => {
  const { sidecar, statuses } = fake()
  sidecar.start()
  await until(() => sidecar.available)
  sidecar.stop()
  await sleep(150)
  assert.equal(sidecar.status, 'stopped')
  assert.deepEqual(statuses, ['starting', 'live', 'stopped'])
})
