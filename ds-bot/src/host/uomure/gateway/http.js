// Added for uomure: the Gateway's HTTP plumbing. The session cookie, the Host and Origin
// checks, JSON replies and bodies, and the app's built interface as static files.
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'

// On https the cookie is `__Host-` prefixed, so another tailnet name cannot set one for this
// Host's address (ts.net names share a site); plain http on loopback cannot use the prefix.
const COOKIE = 'uom_s'
export const cookieName = authority => (isLoopbackAuthority(authority) ? COOKIE : `__Host-${COOKIE}`)
const BODY_MAX = 1024 * 1024
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
}
export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])
export const isLoopbackAuthority = authority => LOOPBACK.has(String(authority).replace(/:\d+$/, '').toLowerCase())
// The address a person's app and browser use: plain HTTP only on loopback, for development.
export const originOf = authority => `${isLoopbackAuthority(authority) ? 'http' : 'https'}://${authority}`

export function cookieOf(req, authority) {
  const wanted = cookieName(authority)
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === wanted) return rest.join('=')
  }
  return undefined
}

export function sessionCookie(value, { authority, maxAge }) {
  return [`${cookieName(authority)}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAge}`, ...(isLoopbackAuthority(authority) ? [] : ['Secure'])].join('; ')
}

export function sendJson(res, status, value, headers = {}) {
  if (res.headersSent) { res.end(); return }
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8', ...headers })
  res.end(JSON.stringify(value))
}

export const failure = (code, message) => ({ ok: false, error: { code, message, details: {} } })

// A POST's JSON body, or undefined when it is not JSON or too long.
export async function jsonBody(req) {
  if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return undefined
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > BODY_MAX) return undefined
    chunks.push(chunk)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

// A file of the built interface for a GET path, confined to `root`; index.html for the
// page itself and for any path without an extension (the window's own routes).
export async function staticFile(root, pathname) {
  let decoded
  try { decoded = decodeURIComponent(pathname) } catch { return undefined }
  if (/[\0\\:]/.test(decoded) || decoded.split('/').some(segment => segment === '..' || segment === '.')) return undefined
  const base = resolve(root)
  const wanted = decoded === '/' || extname(decoded) === '' ? join(base, 'index.html') : resolve(base, `.${decoded}`)
  if (wanted !== base && !wanted.startsWith(`${base}${sep}`)) return undefined
  try {
    const [real, realBase] = await Promise.all([realpath(wanted), realpath(base)])
    if (!real.startsWith(`${realBase}${sep}`)) return undefined
    const info = await stat(real)
    if (!info.isFile()) return undefined
    return { path: real, size: info.size, type: MIME[extname(real).toLowerCase()] ?? 'application/octet-stream' }
  } catch {
    return undefined
  }
}

export function sendFile(res, file) {
  res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': file.type, 'content-length': String(file.size) })
  createReadStream(file.path).pipe(res)
}
