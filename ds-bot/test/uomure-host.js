// Added for uomure: the Host with Bots and no model, for uomure's Host tests. Members'
// answers are played back through session/event, as in rounds.test.js, and the sidecar is
// the real one. Each answer first makes the member's model request, as DSH would, from the
// member's Session so far: the request listeners see it, and `streamed` keeps what reached
// the model. Each Session's Agent has an inbox, as DSH's, that a test fills with `inboxOf`.
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRuntime } from '../index.js'
import { fakeContext } from './fake-ctx.js'
import { afterRound } from './relay-rows.js'

// `home` starts a Host on another's state, as a restart does.
export function start(t, { home = mkdtempSync(join(tmpdir(), 'uomure-context-')) } = {}) {
  const ctx = fakeContext()
  const sent = []
  const streamed = []
  let sessions = 0
  const workspaces = new Map()
  const inboxes = new Map()
  const inboxOf = (sessionId) => {
    if (!inboxes.has(sessionId)) {
      const inbox = { nextStep: [], nextTurn: [] }
      inbox.remove = (id) => {
        const lane = ['nextStep', 'nextTurn'].find(name => inbox[name].some(message => message.id === id))
        if (lane === undefined) return false
        inbox[lane] = inbox[lane].filter(message => message.id !== id)
        return true
      }
      inboxes.set(sessionId, inbox)
    }
    return inboxes.get(sessionId)
  }
  Object.assign(ctx, {
    llm: {
      listProviders: () => [{ id: 'deepseek', name: 'DeepSeek' }],
      listModels: async () => [{ id: 'deepseek-v4-flash' }],
      resolveModelInfo: async () => ({}),
      stream: (options) => { streamed.push(options); return (async function* () {})() },
    },
    workspaceRegistry: {
      get: id => workspaces.get(id),
      resolveByPath: async () => undefined,
      create: async (path) => {
        const workspace = { id: `w${workspaces.size + 1}`, path }
        workspaces.set(workspace.id, workspace)
        return workspace
      },
      archiveSession: async () => {},
    },
    sessionController: {
      create: async () => ({ sessionId: `s${++sessions}` }),
      resolveAgent: async sessionId => ({ agent: { session: { id: sessionId }, followup: message => sent.push({ sessionId, message }), inbox: inboxOf(sessionId) } }),
      selectModel: async () => {},
      prompt: async () => ({ accepted: true }),
      page: async () => ({ events: [] }),
    },
    sessionTitle: { rename: async () => {} },
    sessions: { flush: async () => {} },
  })
  let route
  const register = ctx.connection.fetch.register
  ctx.connection.fetch.register = (options) => {
    route = options
    return register(options)
  }
  const rt = createRuntime(ctx, { home })
  t.after(async () => {
    await ctx.dispose()
    rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  })
  const call = async (endpoint, payload) => (await (await route.fetch(new Request('http://localhost/api/bot', { method: 'POST', body: JSON.stringify({ endpoint, payload }) }))).json()).value
  const emit = async (sessionId, event) => {
    for (const listener of ctx.listeners.get('session/event') ?? []) await listener({ id: sessionId }, event)
  }
  const say = (roomId, text) => emit(roomId, { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text }] } })
  const relay = roomId => rt.teamTools.find(tool => tool.name === 'group_relay')
    .execute({}, { agent: { id: roomId, inbox: inboxOf(roomId) }, callId: randomUUID(), signal: new AbortController().signal })
    .then(value => afterRound(rt, roomId, value))
  let turnNumber = 0
  const histories = new Map()
  const request = async (sessionId, messages) => {
    const listener = (ctx.listeners.get('llm/stream') ?? []).find(item => item.name === 'rewriteRequest')
    if (listener === undefined) return
    await listener({ sessionId, messages }, () => streamed.push({ sessionId, messages }))
  }
  const answer = async (entry, text) => {
    turnNumber += 1
    const reply = { role: 'assistant', content: [{ type: 'text', text }] }
    const history = [...(histories.get(entry.sessionId) ?? []), entry.message]
    histories.set(entry.sessionId, [...history, reply])
    await emit(entry.sessionId, { type: 'turn/start', data: { turn: turnNumber } })
    await emit(entry.sessionId, { type: 'user/message', data: entry.message })
    await request(entry.sessionId, history)
    await emit(entry.sessionId, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } })
    await emit(entry.sessionId, { type: 'turn/end', data: { reason: { kind: 'stop' } } })
  }
  const turns = () => sent.filter(entry => entry.message.source?.role === 'room')
  const nextTurn = async (count, ms = 15_000) => {
    const end = Date.now() + ms
    while (turns().length < count && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20))
    return turns()[count - 1]
  }
  // A room of Chief (admin) and Writer, in DS Bot's default admin mode.
  const team = async (name) => {
    const chief = (await call('state', {})).mainBotId
    const writer = await call('create-bot', { name: 'Writer' })
    const room = await call('create-room', { name, members: [chief, writer.id] })
    return { room, chief, writer: writer.id }
  }
  return { ctx, rt, home, call, emit, say, relay, answer, request, histories, inboxOf, turns, nextTurn, team, sent, streamed }
}

// A POST to the Gateway as a teammate's window sends it.
export function post(port, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path, headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', ...headers } }, (res) => {
      let text = ''
      res.on('data', (chunk) => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode, cookie: res.headers['set-cookie']?.[0]?.split(';')[0], json: () => JSON.parse(text) }))
    })
    req.on('error', reject)
    req.end(JSON.stringify(body))
  })
}

// What DSH does with a prompt: the inbox insert (carrying the request id), then the event.
export async function delivered(host, roomId, prompt, seq) {
  const message = { id: `m${seq}`, messageId: `m${seq}`, source: { kind: 'user', rpcId: prompt.requestId }, content: prompt.content }
  for (const listener of host.ctx.listeners.get('agent/inbox/inserted') ?? []) await listener({ agent: { id: roomId }, message })
  await host.emit(roomId, { type: 'user/message', seq, data: { id: message.id, source: message.source, content: prompt.content } })
}

export function capturePrompts(ctx) {
  const prompts = []
  const prompt = ctx.sessionController.prompt
  ctx.sessionController.prompt = async (options) => { prompts.push(options); return prompt(options) }
  return prompts
}

// Answers every member turn that comes, from turn `from` on, until none comes for a while.
export async function answerRest(host, from) {
  for (let count = from; ; count += 1) {
    const entry = await host.nextTurn(count, 1500)
    if (entry === undefined) return
    await host.answer(entry, 'Noted.')
  }
}

// A firm on the real Host and Gateway: the Host owner Haruka, Rin in Finance and Ken in
// Engineering, both signed in, and a uomure channel where Chief (the admin) is Engineering and
// Writer is Finance. The channel's Session keeps what reaches it, as DSH does, so `room-chat`
// pages it; `emit` and `delivered(firm, …)` add to it.
export async function firmOf(t) {
  const host = start(t)
  const { rt, call, team } = host
  const records = []
  let room
  host.ctx.sessionController.page = async ({ address }) => ({ events: [], records: address?.sessionId === room?.id ? records : [] })
  const emit = async (sessionId, event) => {
    if (sessionId === room?.id) records.push({ event: { time: Date.now(), ...event } })
    await host.emit(sessionId, event)
  }
  t.after(() => rt.uomureEndpoint('team-set', { on: false }))
  const made = await team('Deal')
  room = made.room
  await call('uomure-set', { roomId: room.id, on: true })
  await call('uomure-limits', { roomId: room.id, botId: made.chief, role: 'Engineering' })
  await call('uomure-limits', { roomId: room.id, botId: made.writer, role: 'Finance' })
  const on = await call('uomure-team-set', { on: true, port: 0, owner: { name: 'Haruka', departments: ['Finance', 'Engineering'], limit: 200 } })
  const port = on.team.port
  const join = async (name, departments) => {
    const person = (await call('uomure-person-add', { name, departments, limit: 100 })).people.find(p => p.name === name)
    await call('uomure-person-channels', { personId: person.id, roomIds: [room.id] })
    const { minted } = await call('uomure-token-mint', { personId: person.id })
    const { cookie } = await post(port, '/uomure/session', { token: minted.token, device: 'test' })
    const ask = async (endpoint, payload) => post(port, '/api/bot', { endpoint, payload }, { cookie })
    return { ...person, cookie, ask }
  }
  const rin = await join('Rin', ['Finance'])
  const ken = await join('Ken', ['Engineering'])
  return { ...host, ...made, emit, haruka: on.people[0], rin, ken, port }
}
