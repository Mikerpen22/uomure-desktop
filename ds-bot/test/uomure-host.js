// Added for uomure: the Host with Bots and no model, for uomure's Host tests. Members'
// answers are played back through session/event, as in rounds.test.js, and the sidecar is
// the real one.
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRuntime } from '../index.js'
import { fakeContext } from './fake-ctx.js'
import { afterRound } from './relay-rows.js'

export function start(t) {
  const home = mkdtempSync(join(tmpdir(), 'uomure-context-'))
  const ctx = fakeContext()
  const sent = []
  const streamed = []
  let sessions = 0
  const workspaces = new Map()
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
      resolveAgent: async sessionId => ({ agent: { session: { id: sessionId }, followup: message => sent.push({ sessionId, message }) } }),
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
    .execute({}, { agent: { id: roomId }, callId: randomUUID(), signal: new AbortController().signal })
    .then(value => afterRound(rt, roomId, value))
  let turnNumber = 0
  const answer = async (entry, text) => {
    turnNumber += 1
    await emit(entry.sessionId, { type: 'turn/start', data: { turn: turnNumber } })
    await emit(entry.sessionId, { type: 'user/message', data: entry.message })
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
  return { ctx, rt, call, emit, say, relay, answer, turns, nextTurn, team, sent, streamed }
}
