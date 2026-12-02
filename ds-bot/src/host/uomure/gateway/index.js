// Added for uomure: the Gateway, the one door through which teammates reach a shared Host.
// A second loopback HTTP server, built like DS Bot's local API (host/api/index.js), that
// serves the app's interface, `POST /api/bot`, the live feed and a channel's Session follow
// at the paths the window already uses, so the window runs unchanged. Each request comes
// from a person: their session cookie names them, and only the endpoints in allowlist.js
// reach DS Bot, as `handle(endpoint, payload, signal, { remote: true, person })`.
//
//   POST /uomure/session   { token, device }: a personal token becomes the `uom_s` cookie
//   POST /uomure/sign-out  ends this session
//   GET  /uomure/me        who is signed in
//   POST /api/bot          allowlisted endpoints
//   GET  /api/bot/feed     the live feed, only events about the person's channels
//   GET  /api/bot/session  a channel's own Session, as session-follow.js serves it
//   GET  anything else     the app's built interface
//
// Teammates arrive through `tailscale serve`, so every request comes from 127.0.0.1: the
// Host header must be the configured public address (no DNS rebinding), every POST needs a
// matching Origin and a JSON body, and rate limits key on tokens, sessions and people.
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { SESSION_DAYS } from '../people.js'
import { admit } from './allowlist.js'
import { SECURITY_HEADERS, cookieName, cookieOf, failure, jsonBody, originOf, sendFile, sendJson, sessionCookie, staticFile } from './http.js'
import { createLimiter } from './limits.js'
import { feedEvent, personState } from './view.js'

const MAX_AGE = SESSION_DAYS * 24 * 60 * 60
const KEEPALIVE_MS = 20_000
const SIGNED_OUT = failure('uomure/signed-out', 'Sign in to the team again')
const FORBIDDEN = failure('uomure/forbidden', 'Not available to team members')
const STATE_KEPT = ['since', 'live', 'models', 'avatars']

/**
 * @param {object} options
 * @param {ReturnType<import('../people.js').createPeople>} options.people
 * @param {{ record: Function }} options.audit
 * @param {(endpoint: string, payload: unknown, signal: AbortSignal, meta: object) => Promise<object>} options.handle DS Bot's request handler
 * @param {(request: Request) => Promise<Response>} options.follow DS Bot's Session follow
 * @param {(listener: (event: string, data: unknown) => void) => () => void} options.subscribe DS Bot's live feed
 * @param {(person: object) => object} options.reach the person's channels (see allowlist.js)
 * @param {(requestId: string, personId: string) => void} options.noteRequest who sent a message
 * @param {() => string | undefined} options.uiDir the app's built interface
 */
export function createGateway({ people, audit, handle, follow, subscribe, reach, noteRequest, uiDir, limiter = createLimiter(), warn = () => {} }) {
  let server
  let authority
  // Open feeds and follows, so that ending a session or a person closes theirs at once.
  // Each also says whether it may stay open, which `recheck` asks whenever the team changes.
  const streams = new Set()

  const close = (match) => {
    for (const stream of [...streams]) if (match(stream)) stream.close()
  }
  const closeSessions = (ids) => { const set = new Set(ids); close(stream => set.has(stream.sessionId)) }
  const closePerson = (personId) => { close(stream => stream.personId === personId) }

  const signedIn = (req) => {
    const cookie = cookieOf(req, authority)
    const found = people.sessionOf(cookie)
    return found === undefined ? undefined : { ...found, cookie }
  }

  // A POST must come from the team's own page: its Origin is the public address.
  const sameOrigin = req => req.headers.origin === originOf(authority)

  async function signIn(req, res) {
    if (!sameOrigin(req)) { sendJson(res, 403, failure('uomure/origin', 'Wrong origin')); return }
    const body = await jsonBody(req)
    const tokenId = people.tokenIdOf(body?.token)
    const login = typeof req.headers['tailscale-user-login'] === 'string' ? req.headers['tailscale-user-login'].slice(0, 200) : undefined
    if (!limiter.signInTry(tokenId, login)) {
      audit.record({ actor: tokenId === undefined ? null : `token:${tokenId}`, action: 'sign-in-limited', target: null })
      sendJson(res, 429, failure('uomure/rate-limited', 'Too many sign-ins. Try again in a minute.'))
      return
    }
    const result = body === undefined ? { error: 'malformed' } : await people.signIn(body.token, body.device)
    if (result.error !== undefined) {
      audit.record({ actor: tokenId === undefined ? null : `token:${tokenId}`, action: 'sign-in-failed', target: null, detail: { reason: result.error } })
      sendJson(res, 401, failure('uomure/sign-in', 'This token does not open this team'))
      return
    }
    limiter.signInSucceeded(tokenId, login)
    closeSessions(result.ended)
    audit.record({ actor: result.person.id, action: 'sign-in', target: `session:${result.session.id}`, detail: { token: result.session.tokenId, device: result.session.device } })
    sendJson(res, 200, { ok: true, value: { person: result.person } }, { 'set-cookie': sessionCookie(result.cookie, { authority, maxAge: MAX_AGE }) })
  }

  async function signOut(req, res, found) {
    if (!sameOrigin(req)) { sendJson(res, 403, failure('uomure/origin', 'Wrong origin')); return }
    people.revokeSession(found.session.id)
    closeSessions([found.session.id])
    audit.record({ actor: found.person.id, action: 'sign-out', target: `session:${found.session.id}` })
    sendJson(res, 200, { ok: true, value: null }, { 'set-cookie': sessionCookie('', { authority, maxAge: 0 }) })
  }

  async function botRequest(req, res, found) {
    if (!sameOrigin(req)) { sendJson(res, 403, failure('uomure/origin', 'Wrong origin')); return }
    const body = await jsonBody(req)
    if (body === undefined) { sendJson(res, 400, failure('uomure/invalid', 'Expected a JSON body')); return }
    const endpoint = String(body.endpoint ?? '')
    const payload = body.payload ?? {}
    const person = found.person
    const area = reach(person)
    if (admit(endpoint, payload, area) === undefined) { sendJson(res, 403, FORBIDDEN); return }
    // `state` takes only what a window asks with: its locale would change the Host owner's.
    let sent = endpoint === 'state' ? Object.fromEntries(STATE_KEPT.filter(key => payload[key] !== undefined).map(key => [key, payload[key]])) : payload
    if (endpoint === 'send') {
      if (!limiter.send(person.id)) { sendJson(res, 429, failure('uomure/rate-limited', 'Too many messages. Wait a minute.')); return }
      // The Gateway names the request, so the message is known to be this person's; a
      // retry with the window's own id keeps its id, so it is still sent once.
      const own = typeof payload.requestId === 'string' && payload.requestId !== '' ? createHash('sha256').update(payload.requestId).digest('hex').slice(0, 32) : randomUUID()
      const requestId = `uomure-${person.id}-${own}`
      noteRequest(requestId, person.id)
      sent = { ...payload, requestId }
    }
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    const result = await handle(endpoint, sent, abort.signal, { remote: true, person })
    const value = endpoint === 'state' && result?.ok === true ? { ...result, value: personState(result.value, { rooms: area.rooms, person }) } : result
    sendJson(res, 200, value)
  }

  // An event stream that ends when the session, the person or the Gateway does, or when
  // `allowed` (asked with the person as they are now) says no.
  function openStream(res, found, onClose, allowed = () => true) {
    res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'text/event-stream; charset=utf-8' })
    // The window learns the stream is open before its first event.
    res.flushHeaders()
    const cookie = found.cookie
    const stream = {
      personId: found.person.id,
      sessionId: found.session.id,
      check: () => {
        const now = people.sessionOf(cookie)
        if (now === undefined || !allowed(now.person)) stream.close()
      },
      close: () => {
        if (!streams.delete(stream)) return
        onClose()
        res.end()
      },
    }
    streams.add(stream)
    res.once('close', () => stream.close())
    return stream
  }

  function feed(res, found) {
    let area = reach(found.person)
    const keepalive = setInterval(() => res.write(': keepalive\n\n'), KEEPALIVE_MS)
    keepalive.unref?.()
    let stop = () => {}
    openStream(res, found, () => { clearInterval(keepalive); stop() }, (person) => { area = reach(person); return true })
    stop = subscribe((event, data) => {
      if (!feedEvent(event, data, area)) return
      // `hello` may carry the owner's latest phone notice: a person gets the revision only.
      const shown = event === 'hello' ? { revision: data?.revision, resumed: false, ...(data?.boot ? { boot: data.boot } : {}) } : data
      res.write(`event: ${event}\ndata: ${JSON.stringify(shown)}\n\n`)
    })
  }

  async function sessionFollow(req, res, url, found) {
    const id = url.searchParams.get('id') ?? ''
    if (url.searchParams.get('parent') !== null || reach(found.person).roomOf(id) === undefined) { sendJson(res, 403, FORBIDDEN); return }
    const abort = new AbortController()
    const forwarded = new URL(`http://127.0.0.1${url.pathname}`)
    for (const key of ['id', 'max', 'after']) if (url.searchParams.get(key) !== null) forwarded.searchParams.set(key, url.searchParams.get(key))
    const response = await follow(new Request(forwarded, { signal: abort.signal }))
    if (response.status !== 200 || response.body === null) {
      res.writeHead(response.status, { ...SECURITY_HEADERS, 'content-type': response.headers.get('content-type') ?? 'application/json' })
      res.end(Buffer.from(await response.arrayBuffer()))
      return
    }
    const body = Readable.fromWeb(response.body)
    openStream(res, found, () => { abort.abort(); body.destroy() }, person => reach(person).roomOf(id) !== undefined)
    body.on('error', () => res.end())
    body.pipe(res)
  }

  async function onRequest(req, res) {
    // DNS rebinding: a page on another name that resolves here is never served.
    if (req.headers.host !== authority) { sendJson(res, 421, failure('uomure/host', 'Wrong host')); return }
    const url = new URL(req.url ?? '/', 'http://gateway.invalid')
    const route = `${req.method} ${url.pathname}`
    if (route === 'POST /uomure/session') { await signIn(req, res); return }
    const found = signedIn(req)
    if (found === undefined) {
      sendJson(res, 401, SIGNED_OUT, req.headers.cookie?.includes(`${cookieName(authority)}=`) ? { 'set-cookie': sessionCookie('', { authority, maxAge: 0 }) } : {})
      return
    }
    if (!limiter.request(found.session.id)) { sendJson(res, 429, failure('uomure/rate-limited', 'Too many requests. Wait a minute.')); return }
    if (route === 'POST /uomure/sign-out') { await signOut(req, res, found); return }
    if (route === 'GET /uomure/me') { sendJson(res, 200, { ok: true, value: { person: found.person } }); return }
    if (route === 'POST /api/bot') { await botRequest(req, res, found); return }
    if (route === 'GET /api/bot/feed') { feed(res, found); return }
    if (route === 'GET /api/bot/session') { await sessionFollow(req, res, url, found); return }
    if (req.method !== 'GET') { sendJson(res, 405, failure('uomure/method', 'Method not allowed')); return }
    if (url.pathname.startsWith('/api/')) { sendJson(res, 403, FORBIDDEN); return }
    const root = uiDir()
    const file = root === undefined ? undefined : await staticFile(root, url.pathname)
    if (file === undefined) { sendJson(res, 404, failure('uomure/not-found', 'Not found')); return }
    sendFile(res, file)
  }

  async function start({ port, authority: publicAuthority }) {
    await stop()
    const next = createServer((req, res) => {
      onRequest(req, res).catch((error) => {
        warn('uomure: gateway: %s', error?.message ?? error)
        sendJson(res, 500, failure('uomure/internal', 'The Host could not answer'))
      })
    })
    await new Promise((resolve, reject) => {
      next.once('error', reject)
      next.listen(port, '127.0.0.1', () => { next.off('error', reject); resolve() })
    })
    server = next
    const bound = next.address().port
    authority = publicAuthority || `127.0.0.1:${bound}`
    return { port: bound, authority, url: originOf(authority) }
  }

  async function stop() {
    close(() => true)
    const running = server
    server = undefined
    if (running === undefined) return
    await new Promise((resolve) => {
      running.closeAllConnections?.()
      running.close(() => resolve())
    })
  }

  // The team changed (a channel, a person, a session): streams that may no longer be open close.
  const recheck = () => { for (const stream of [...streams]) stream.check() }

  return { start, stop, closeSessions, closePerson, recheck, running: () => server !== undefined }
}
