// Added for uomure: the Gateway as a teammate's app meets it, over real HTTP: sign-in and
// its cookie, the Host and Origin checks, the allowlist, the rate limits, the feed closing
// when a token is revoked, and the audit chain. The Host behind it is faked; uomure-team
// tests the Gateway on the real Host.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createAudit, verifyAudit } from '../src/host/uomure/audit.js'
import { createGateway } from '../src/host/uomure/gateway/index.js'
import { LIMITS } from '../src/host/uomure/gateway/limits.js'
import { createPeople } from '../src/host/uomure/people.js'

function setup(t, { follow } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'uomure-gateway-'))
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>uomure</title>')
  const people = createPeople({ dir })
  const audit = createAudit({ dir })
  const handled = []
  const listeners = new Set()
  const notes = new Map()
  const deal = { id: 'r_deal', members: ['b_chief'] }
  // The person's channels, which a test may take away.
  const channels = new Set([deal.id])
  const gateway = createGateway({
    people,
    audit,
    uiDir: () => dir,
    handle: async (endpoint, payload, _signal, meta) => {
      handled.push({ endpoint, payload, meta })
      if (endpoint === 'state') return { ok: true, value: { revision: 3, rooms: [{ id: 'r_deal', name: 'Deal', members: ['b_chief'] }, { id: 'r_board', name: 'Board', members: ['b_cfo'] }], bots: [{ id: 'b_chief', name: 'Chief', instructions: 'secret prompt' }, { id: 'b_cfo', name: 'CFO' }], prefs: { theme: 'dark' }, secrets: [{ name: 'OPENAI_API_KEY' }] } }
      return { ok: true, value: { endpoint } }
    },
    follow: follow ?? (async () => new Response('event: frame\ndata: {}\n\n', { headers: { 'content-type': 'text/event-stream' } })),
    subscribe: (listener) => { listeners.add(listener); listener('hello', { revision: 3, notice: { text: 'the owner\'s phone' } }); return () => listeners.delete(listener) },
    reach: () => ({
      rooms: new Set(channels),
      roomOf: id => (channels.has(deal.id) && (id === deal.id || id === 's_deal') ? deal : undefined),
      seesBot: id => deal.members.includes(id),
      roomOfSession: id => (id === 's_deal' || id === 's_chief_in_deal' ? deal : undefined),
    }),
    noteRequest: (requestId, personId) => notes.set(requestId, personId),
  })
  t.after(async () => {
    await gateway.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  return { dir, people, audit, gateway, handled, listeners, notes, channels }
}

// One HTTP exchange with the Gateway; `stream` keeps the response open and collects it.
function http(port, { method = 'GET', path = '/', headers = {}, body, host = `127.0.0.1:${port}` }) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { host, ...headers } }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { text += chunk })
      const done = () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) })
      if (String(res.headers['content-type']).startsWith('text/event-stream')) resolve({ status: res.statusCode, headers: res.headers, res, read: () => text, ended: new Promise(end => res.on('end', end)) })
      else res.on('end', done)
    })
    req.on('error', reject)
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body))
    req.end()
  })
}

async function joined(t) {
  const env = setup(t)
  const { port, authority, url } = await env.gateway.start({ port: 0 })
  const origin = url
  const rin = env.people.addPerson({ name: 'Rin', title: 'Incident Commander', departments: ['Security'], limit: 100 })
  const { token, meta } = await env.people.mintToken(rin.id)
  const post = (path, body, { cookie, headers = {} } = {}) => http(port, { method: 'POST', path, body, headers: { origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers } })
  const signIn = async (value = token) => post('/uomure/session', { token: value, device: 'Rin\'s laptop' })
  const res = await signIn()
  const cookie = res.headers['set-cookie']?.[0]?.split(';')[0]
  const bot = (endpoint, payload = {}, options) => post('/api/bot', { endpoint, payload }, { cookie, ...options })
  return { ...env, port, authority, origin, rin, token, tokenId: meta.id, signIn, post, bot, cookie, signInResponse: res }
}

test('a token signs in: an HttpOnly, SameSite=Strict cookie, Secure except on loopback; a wrong one is refused', async (t) => {
  const { signInResponse, signIn, port, cookie, audit, rin, token } = await joined(t)
  assert.equal(signInResponse.status, 200)
  assert.equal(signInResponse.json().value.person.name, 'Rin')
  const flags = signInResponse.headers['set-cookie'][0]
  assert.match(flags, /^uom_s=[0-9a-f]{16}\.[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000$/)
  assert.ok(!flags.includes('Secure'), 'plain HTTP on loopback')
  assert.ok(!flags.includes(token), 'the cookie is never the token')
  const me = await http(port, { path: '/uomure/me', headers: { cookie } })
  assert.equal(me.json().value.person.id, rin.id)

  const wrong = await signIn(`${token.slice(0, -2)}xx`)
  assert.equal(wrong.status, 401)
  assert.equal(wrong.headers['set-cookie'], undefined)
  assert.equal((await http(port, { path: '/uomure/me' })).status, 401, 'no cookie, no way in')
  assert.equal((await http(port, { path: '/' })).status, 401, 'not even the page')
  const actions = audit.lines().map(line => JSON.parse(line).action)
  assert.deepEqual(actions, ['sign-in', 'sign-in-failed'])
  assert.equal(verifyAudit(audit.lines()), -1)
})

test('a public address gets a Secure, __Host- cookie that no other tailnet name can set', async (t) => {
  const env = setup(t)
  const { port } = await env.gateway.start({ port: 0, authority: 'host.example.ts.net' })
  const rin = env.people.addPerson({ name: 'Rin', limit: 1 })
  const { token } = await env.people.mintToken(rin.id)
  const res = await http(port, { method: 'POST', path: '/uomure/session', host: 'host.example.ts.net', body: { token }, headers: { origin: 'https://host.example.ts.net', 'content-type': 'application/json' } })
  assert.equal(res.status, 200)
  assert.match(res.headers['set-cookie'][0], /^__Host-uom_s=[0-9a-f]{16}\.[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure$/)
})

test('the Host header must be the team address and every POST needs its Origin and a JSON body', async (t) => {
  const { port, cookie, post, bot, token } = await joined(t)
  const rebound = await http(port, { path: '/', host: 'evil.example:80', headers: { cookie } })
  assert.equal(rebound.status, 421)
  assert.equal((await post('/uomure/session', { token }, { headers: { origin: 'http://evil.example' } })).status, 403)
  assert.equal((await bot('state', {}, { headers: { origin: 'http://evil.example' } })).status, 403)
  const form = await http(port, { method: 'POST', path: '/api/bot', body: 'endpoint=state', headers: { cookie, origin: `http://127.0.0.1:${port}`, 'content-type': 'application/x-www-form-urlencoded' } })
  assert.equal(form.status, 400)
  assert.equal((await post('/api/bot', { endpoint: 'state' })).status, 401, 'no cookie')
})

test('only allowlisted endpoints reach the Host, each for the person\'s own channels', async (t) => {
  const { bot, handled, rin, notes } = await joined(t)
  for (const endpoint of ['providers', 'provider-key', 'models', 'set-prefs', 'create-bot', 'terminal-open', 'workspace-read', 'memory-view', 'chat', 'plugins-list', 'phone-pair', 'im-add', 'uomure-team', 'uomure-token-mint', 'uomure-audience', 'stage-image', 'approval-answer']) {
    const res = await bot(endpoint, {})
    assert.equal(res.status, 403, endpoint)
    assert.equal(res.json().error.code, 'uomure/forbidden')
  }
  assert.equal((await bot('room-chat', { roomId: 'r_board' })).status, 403, 'a channel that is not theirs')
  assert.equal((await bot('session-page', { sessionId: 's_other' })).status, 403, 'a Session that is not a channel of theirs')
  assert.equal((await bot('session-page', { sessionId: 's_deal', parent: 's_deal' })).status, 403, 'a subagent of a channel')
  assert.equal((await bot('send', { sessionId: 's_deal', text: 'hi', images: ['x'] })).status, 403, 'uploads stay off')
  assert.equal((await bot('avatar', { botId: 'b_cfo' })).status, 403, 'a Bot outside their channels')
  assert.equal(handled.length, 0, 'nothing refused reached the Host')

  assert.equal((await bot('room-chat', { roomId: 'r_deal' })).status, 200)
  const sent = await bot('send', { sessionId: 's_deal', text: 'Rotate the keys', requestId: 'window-1' })
  assert.equal(sent.status, 200)
  const send = handled.find(entry => entry.endpoint === 'send')
  assert.match(send.payload.requestId, new RegExp(`^uomure-${rin.id}-[0-9a-f]{32}$`), 'the Gateway names the request')
  assert.equal(notes.get(send.payload.requestId), rin.id)
  assert.deepEqual(send.meta, { remote: true, person: send.meta.person })
  assert.equal(send.meta.person.id, rin.id)
})

test('state shows a person only their channels and the Bots in them', async (t) => {
  const { bot, handled } = await joined(t)
  const state = (await bot('state', { locale: 'de', since: 2 })).json().value
  assert.deepEqual(handled.at(-1).payload, { since: 2 }, "a person's locale never reaches the Host owner's")
  assert.deepEqual(state.rooms.map(room => room.id), ['r_deal'])
  assert.deepEqual(state.bots, [{ id: 'b_chief', name: 'Chief', hidden: true }])
  assert.deepEqual(state.prefs, {})
  assert.deepEqual(state.secrets, [])
  assert.equal(state.uomurePerson.name, 'Rin')
  assert.ok(!JSON.stringify(state).includes('secret prompt'))
  assert.ok(!JSON.stringify(state).includes('OPENAI_API_KEY'))
})

test('the feed carries only the person\'s channels, and revoking the token closes it at once', async (t) => {
  const { port, cookie, listeners, people, gateway, tokenId, bot } = await joined(t)
  const feed = await http(port, { path: '/api/bot/feed', headers: { cookie } })
  assert.equal(feed.status, 200)
  for (const [event, data] of [['room', { roomId: 'r_board' }], ['room', { roomId: 'r_deal' }], ['message', { botId: 'b_chief' }], ['stream', { sessionId: 's_cfo' }], ['stream', { sessionId: 's_chief_in_deal', text: 'drafting' }], ['notice', { text: 'phone' }]]) {
    for (const listener of listeners) listener(event, data)
  }
  await new Promise(resolve => setTimeout(resolve, 50))
  const frames = feed.read().split('\n\n').filter(Boolean)
  assert.deepEqual(frames, [
    'event: hello\ndata: {"revision":3,"resumed":false}',
    'event: room\ndata: {"roomId":"r_deal"}',
    'event: stream\ndata: {"sessionId":"s_chief_in_deal","text":"drafting"}',
  ])
  const { sessions } = people.revokeToken(tokenId)
  gateway.closeSessions(sessions)
  await feed.ended
  assert.equal(listeners.size, 0, 'the closed feed stopped listening')
  assert.equal((await bot('state', {})).status, 401)
})

test('an open follow closes when the person loses the channel', async (t) => {
  const env = setup(t, { follow: async () => new Response(new ReadableStream({ start() {} }), { headers: { 'content-type': 'text/event-stream' } }) })
  const { port, url } = await env.gateway.start({ port: 0 })
  const rin = env.people.addPerson({ name: 'Rin', limit: 1 })
  const { token } = await env.people.mintToken(rin.id)
  const res = await http(port, { method: 'POST', path: '/uomure/session', body: { token }, headers: { origin: url, 'content-type': 'application/json' } })
  const cookie = res.headers['set-cookie'][0].split(';')[0]
  const follow = await http(port, { path: '/api/bot/session?id=s_deal', headers: { cookie } })
  assert.equal(follow.status, 200)
  env.gateway.recheck()
  env.channels.clear()
  env.gateway.recheck()
  await follow.ended
})

test('a channel\'s Session follow is served for the person\'s channels only', async (t) => {
  const { port, cookie } = await joined(t)
  assert.equal((await http(port, { path: '/api/bot/session?id=s_other', headers: { cookie } })).status, 403)
  const follow = await http(port, { path: '/api/bot/session?id=s_deal', headers: { cookie } })
  assert.equal(follow.status, 200)
  await follow.ended
  assert.match(follow.read(), /event: frame/)
})

test('rate limits: failed sign-ins per token and overall, requests per session, sends per person', async (t) => {
  const { signIn, token, tokenId, bot, people, rin } = await joined(t)
  const wrongSecret = id => `uom_${id}_${'A'.repeat(43)}`
  for (let i = 0; i < LIMITS.failedPerToken; i += 1) assert.equal((await signIn(wrongSecret(tokenId))).status, 401)
  assert.equal((await signIn(token)).status, 429, 'even the right secret waits once its token failed too often')
  // Other tokens are counted together too.
  const other = await people.mintToken(rin.id)
  for (let i = LIMITS.failedPerToken; i < LIMITS.failedOverall; i += 1) await signIn(wrongSecret(`${String(i).padStart(8, '0')}`))
  assert.equal((await signIn(other.token)).status, 429)

  for (let i = 0; i < LIMITS.sendsPerPerson; i += 1) assert.equal((await bot('send', { sessionId: 's_deal', text: `m${i}` })).status, 200)
  assert.equal((await bot('send', { sessionId: 's_deal', text: 'one too many' })).status, 429)
  let status = 200
  for (let i = LIMITS.sendsPerPerson + 2; i <= LIMITS.requestsPerSession + 1 && status === 200; i += 1) status = (await bot('room-chat', { roomId: 'r_deal' })).status
  assert.equal(status, 429)
})
