// Runs python/sidecar.py and keeps it running: JSON-lines calls over its stdin and stdout,
// a restart with backoff when it stops, and an explicit status. Calls made while it is not
// `live` fail at once with `uomure/paused`, so a caller can never mistake a missing protocol
// for an answer from it.
import { spawn as nodeSpawn } from 'node:child_process'
import { createInterface } from 'node:readline'

// The sidecar's exit code when its protocol file does not match the vendored sha256:
// starting it again cannot help, so it is not restarted.
const EXIT_REFUSED = 3
const STDERR_TAIL_CHARS = 2000

export const SIDECAR_DEFAULTS = { firstDelayMs: 500, maxDelayMs: 30_000, callTimeoutMs: 20_000 }

const paused = () => Object.assign(new Error('The uomure protocol is not running'), { code: 'uomure/paused' })

export function createSidecar({ command, args, cwd, env, spawn = nodeSpawn, warn = () => {}, options = SIDECAR_DEFAULTS }) {
  const { firstDelayMs, maxDelayMs, callTimeoutMs } = { ...SIDECAR_DEFAULTS, ...options }
  const listeners = new Set()
  const pending = new Map()
  let status = 'stopped'
  let child
  let nextId = 0
  let attempts = 0
  let timer
  let hello

  const setStatus = (next) => {
    if (next === status) return
    status = next
    for (const listener of listeners) listener(status)
  }

  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId
    const timeout = setTimeout(() => {
      pending.delete(id)
      reject(Object.assign(new Error(`uomure sidecar did not answer ${method}`), { code: 'uomure/timeout' }))
      // A sidecar that stops answering is restarted like one that stopped.
      child?.kill('SIGKILL')
    }, callTimeoutMs)
    pending.set(id, { resolve, reject, timeout })
    child.stdin.write(`${JSON.stringify({ id, method, params })}\n`)
  })

  const settle = (line) => {
    let reply
    try { reply = JSON.parse(line) } catch { return }
    const entry = pending.get(reply?.id)
    if (entry === undefined) return
    pending.delete(reply.id)
    clearTimeout(entry.timeout)
    if (reply.ok === true) entry.resolve(reply.result)
    else entry.reject(Object.assign(new Error(String(reply.error?.message ?? 'uomure sidecar error')), { code: `uomure/${reply.error?.code ?? 'error'}` }))
  }

  const scheduleRestart = () => {
    const delay = Math.min(maxDelayMs, firstDelayMs * 2 ** attempts)
    attempts += 1
    timer = setTimeout(() => { timer = undefined; launch() }, delay)
  }

  function launch() {
    setStatus('starting')
    let stderr = ''
    const proc = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    child = proc
    proc.stdin.on('error', () => {})
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (chunk) => { stderr = `${stderr}${chunk}`.slice(-STDERR_TAIL_CHARS) })
    createInterface({ input: proc.stdout }).on('line', settle)
    proc.once('error', (error) => { warn('uomure: the sidecar did not start: %s', error?.message ?? error) })
    proc.once('close', (code) => {
      if (child !== proc) return
      child = undefined
      for (const [id, entry] of pending) {
        clearTimeout(entry.timeout)
        entry.reject(paused())
        pending.delete(id)
      }
      if (status === 'stopped') return
      if (stderr.trim() !== '') warn('uomure: the sidecar stopped (exit %s): %s', code, stderr.trim())
      if (code === EXIT_REFUSED) {
        setStatus('refused')
        return
      }
      setStatus('down')
      scheduleRestart()
    })
    send('hello', {}).then((result) => {
      if (child !== proc) return
      hello = result
      attempts = 0
      setStatus('live')
    }, () => { if (child === proc) proc.kill('SIGKILL') })
  }

  return {
    get status() { return status },
    get available() { return status === 'live' },
    get hello() { return hello },
    onStatus(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start() {
      if (status !== 'stopped') return
      launch()
    },
    call(method, params) {
      if (status !== 'live') return Promise.reject(paused())
      return send(method, params)
    },
    stop() {
      setStatus('stopped')
      clearTimeout(timer)
      timer = undefined
      const proc = child
      if (proc === undefined) return
      proc.stdin.end()
      setTimeout(() => { if (proc.exitCode === null) proc.kill('SIGKILL') }, 2000).unref?.()
    },
  }
}
