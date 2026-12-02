// Added for uomure: the team's audit log, `audit.jsonl`. Append-only, one JSON line per
// entry: { at, actor, action, target, detail, prev }, where `prev` is the sha256 of the
// previous line as written (the first entry's is 64 zeros). Changing or removing a line
// breaks the chain at the next one, which `verifyAudit` reports.
import { createHash } from 'node:crypto'
import { appendFileSync, chmodSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const FILE = 'audit.jsonl'
export const GENESIS = '0'.repeat(64)
const sha256 = text => createHash('sha256').update(text).digest('hex')

const linesOf = (path) => {
  try {
    return readFileSync(path, 'utf8').split('\n').filter(line => line !== '')
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
}

// Whether every line's `prev` is the hash of the line before it: the index of the first
// line that breaks the chain, or -1.
export function verifyAudit(lines) {
  let prev = GENESIS
  for (const [index, line] of lines.entries()) {
    let entry
    try { entry = JSON.parse(line) } catch { return index }
    if (entry?.prev !== prev) return index
    prev = sha256(line)
  }
  return -1
}

export function createAudit({ dir, now = Date.now }) {
  const path = join(dir, FILE)
  let prev = (() => {
    const last = linesOf(path).at(-1)
    return last === undefined ? GENESIS : sha256(last)
  })()
  // Writes are synchronous so two entries can never take the same `prev`.
  const record = ({ actor, action, target = null, detail = null }) => {
    const line = JSON.stringify({ at: new Date(now()).toISOString(), actor, action, target, detail, prev })
    mkdirSync(dir, { recursive: true })
    appendFileSync(path, `${line}\n`, { encoding: 'utf8', mode: 0o600 })
    try { chmodSync(path, 0o600) } catch { /* Windows has no modes */ }
    prev = sha256(line)
  }
  return { record, lines: () => linesOf(path), path }
}
