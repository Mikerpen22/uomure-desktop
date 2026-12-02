// Added for uomure: team mode. The app joins a team's shared Host through its uomure Gateway
// instead of starting a Host of its own. `team.json` in the app's own data keeps only the
// team's address; the personal token is posted once to the Gateway and never stored, and the
// session cookie it returns lives in a partition of its own, named after the address.
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const FILE = 'team.json'
// `--join` opens the Join card; `--join=signedOut` says why it came back.
export const JOIN_ARG = '--join'
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])
const TOKEN = /^uom_[0-9a-f]{8}_[A-Za-z0-9_-]{43}$/
const SIGN_IN_MS = 15_000

export const teamFile = userData => join(userData, FILE)

export function readTeam(userData) {
  try {
    const { origin } = JSON.parse(readFileSync(teamFile(userData), 'utf8'))
    return typeof origin === 'string' && originOf(origin) === origin ? { origin } : undefined
  } catch {
    return undefined
  }
}

export const writeTeam = (userData, origin) => writeFileSync(teamFile(userData), `${JSON.stringify({ origin })}\n`, { mode: 0o600 })
export const clearTeam = userData => rmSync(teamFile(userData), { force: true })

/** Why the app opens on the Join card: undefined when it should not, '' for no reason given. */
export function joinWanted(argv, userData) {
  const arg = argv.find(value => value === JOIN_ARG || value.startsWith(`${JOIN_ARG}=`))
  if (arg !== undefined) return arg.slice(JOIN_ARG.length + 1)
  return readTeam(userData) === undefined ? undefined : ''
}

// A team's address as the user typed it, as an origin: https, or plain http on this computer
// only (a Gateway in development). Undefined when it is not one.
export function originOf(text) {
  const typed = String(text ?? '').trim()
  let url
  try {
    // An address without a scheme is https, except this computer's own, which is plain http.
    url = new URL(typed.includes('://') ? typed : `https://${typed}`)
    if (!typed.includes('://') && LOOPBACK.has(url.hostname)) url = new URL(`http://${typed}`)
  } catch {
    return undefined
  }
  if (url.username !== '' || url.password !== '') return undefined
  if (url.protocol === 'https:') return url.origin
  if (url.protocol === 'http:' && LOOPBACK.has(url.hostname)) return url.origin
  return undefined
}

export const partitionOf = origin => `persist:team-${createHash('sha256').update(origin).digest('hex').slice(0, 16)}`

/**
 * Posts a personal token to the team's Gateway from `ses`, which keeps the session cookie.
 * @returns {Promise<'ok' | 'wrong' | 'unreachable' | 'limited'>}
 */
export async function signIn(ses, origin, token, device) {
  if (!TOKEN.test(String(token ?? '').trim())) return 'wrong'
  try {
    const res = await ses.fetch(`${origin}/uomure/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ token: String(token).trim(), device }),
      credentials: 'include',
      signal: AbortSignal.timeout(SIGN_IN_MS),
    })
    if (res.status === 200) return 'ok'
    if (res.status === 429) return 'limited'
    return res.status === 401 ? 'wrong' : 'unreachable'
  } catch {
    return 'unreachable'
  }
}

/** Ends this app's session at the Gateway, if it answers, and forgets the cookie. */
export async function signOut(ses, origin) {
  await ses.fetch(`${origin}/uomure/sign-out`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: '{}', credentials: 'include', signal: AbortSignal.timeout(SIGN_IN_MS) }).catch(() => {})
  await ses.clearStorageData({ origin }).catch(() => {})
}

// The Gateway's session cookie: `__Host-uom_s` on https, `uom_s` on this computer's own address.
const SESSION_COOKIES = new Set(['uom_s', '__Host-uom_s'])

export async function hasSession(ses, origin) {
  const cookies = await ses.cookies.get({ url: `${origin}/` }).catch(() => [])
  return cookies.some(cookie => SESSION_COOKIES.has(cookie.name))
}

// The team's page may use no device: no camera, microphone, location, notifications of its
// own or clipboard reads; only writing to the clipboard, for its copy buttons. The app's own
// bridge notifies for it.
const PAGE_ALLOWED = new Set(['clipboard-sanitized-write'])
export function denyDevices(ses) {
  ses.setPermissionRequestHandler((_contents, permission, callback) => { callback(PAGE_ALLOWED.has(permission)) })
  ses.setPermissionCheckHandler((_contents, permission) => PAGE_ALLOWED.has(permission))
}
