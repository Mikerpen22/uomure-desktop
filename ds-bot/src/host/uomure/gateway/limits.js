// Added for uomure: the Gateway's rate limits. Every request reaches the Gateway from
// 127.0.0.1 (Tailscale serve forwards it), so limits are keyed by token, session and
// person, never by address; failed sign-ins overall are kept per Tailscale login when
// `tailscale serve` names one, so one tailnet user cannot lock everyone out. A sliding
// one-minute window per key.
const WINDOW_MS = 60_000
export const LIMITS = {
  // Failed sign-ins per token id, and for everyone together.
  failedPerToken: 10,
  failedOverall: 30,
  // Requests per session, and messages sent per person.
  requestsPerSession: 120,
  sendsPerPerson: 20,
}
// Keys kept at most; the oldest go first.
const KEYS_MAX = 4096

export function createLimiter({ now = Date.now, limits = LIMITS } = {}) {
  const hits = new Map()
  const recent = (key) => {
    const at = now()
    const kept = (hits.get(key) ?? []).filter(time => at - time < WINDOW_MS)
    hits.set(key, kept)
    return kept
  }
  const full = (key, limit) => recent(key).length >= limit
  const hit = (key) => {
    hits.set(key, [...recent(key), now()])
    while (hits.size > KEYS_MAX) hits.delete(hits.keys().next().value)
  }
  const unhit = (key) => { hits.set(key, recent(key).slice(0, -1)) }
  const signInKeys = (tokenId, who) => [`failed:all:${who ?? ''}`, ...(tokenId === undefined ? [] : [`failed:${tokenId}`])]
  return {
    // A sign-in may be tried while neither its token's nor its login's failures are full. It
    // counts as failed from the start, so sign-ins that run at once cannot pass the limit
    // together; one that succeeds is taken back.
    signInTry: (tokenId, who) => {
      const [overall, token] = signInKeys(tokenId, who)
      if (full(overall, limits.failedOverall) || (token !== undefined && full(token, limits.failedPerToken))) return false
      for (const key of signInKeys(tokenId, who)) hit(key)
      return true
    },
    signInSucceeded: (tokenId, who) => { for (const key of signInKeys(tokenId, who)) unhit(key) },
    // Counts the request; false when the session is over its limit.
    request: (sessionId) => {
      if (full(`session:${sessionId}`, limits.requestsPerSession)) return false
      hit(`session:${sessionId}`)
      return true
    },
    send: (personId) => {
      if (full(`send:${personId}`, limits.sendsPerPerson)) return false
      hit(`send:${personId}`)
      return true
    },
  }
}
