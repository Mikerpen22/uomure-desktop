// Added for uomure (M4c, from the research thread's v2.2 round): whether a Bot's reply that
// answers no call or delegation is substantive or a bare acknowledgement. F1 drops acks, so
// a teammate's real answer mapped to `ack` vanished from the protocol along with "Noted,
// standing by". A reply is an ack only when it is short, holds no number or id, and is made
// of acknowledgement phrases; anything else is substantive, because losing content costs
// more than one more line. The research thread mirrors this rule: keep the words, the
// threshold and the test here.

// The event kind of a substantive reply. F1 v2.0's compile_context skips every event that is
// not an action (commit_request, artifact, claim) while any directive is pinned, and every
// thread starts with a person's line, which is a pinned directive: a `proposal` would reach
// almost no one, as an `ack` does. A result is an artifact for the same reason. When a
// protocol version that delivers proposals under a pinned order is adopted, change this
// constant to 'proposal' and nothing else.
export const SUBSTANTIVE_KIND = 'artifact'

export const ACK_WORDS_MAX = 12
export const ACK_PHRASES = Object.freeze([
  'noted', 'ok', 'okay', 'got it', 'will do', 'standing by', 'on it', 'thanks', 'thank you', 'understood',
  'acknowledged', 'roger', 'copy that', 'sounds good',
  '承知しました', '承知いたしました', 'かしこまりました', '了解しました', '了解です', '了解', 'ありがとうございます', '対応します',
])
// Words an acknowledgement may carry around its phrases: "I'm on it", "Noted and standing by".
// Apostrophes are dropped first: "we're" is "were".
const FILLER = new Set(['i', 'im', 'ill', 'we', 'were', 'am', 'are', 'and', 'all', 'right', 'here', 'now', 'will', 'be'])

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Longest first, so "thank you" goes before "thanks" could split it. A Latin phrase counts
// only as whole words ("ok" is not in "book"); Japanese has no spaces between words.
const PHRASES = new RegExp([...ACK_PHRASES].sort((a, b) => b.length - a.length)
  .map(phrase => (/^[\x20-\x7e]+$/.test(phrase) ? `(?<![\\p{L}\\p{N}])${escape(phrase)}(?![\\p{L}\\p{N}])` : escape(phrase))).join('|'), 'giu')

/**
 * @param {string} text a Bot's reply, without its speaker name
 * @returns {'ack' | typeof SUBSTANTIVE_KIND}
 */
export function replyKind(text) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0 || words.length > ACK_WORDS_MAX || /\p{Nd}/u.test(text)) return SUBSTANTIVE_KIND
  const rest = String(text).toLowerCase().replace(PHRASES, ' ').replace(/[’']/g, '')
    .split(/[\s\p{P}\p{S}]+/u).filter(word => word !== '')
  // A mention's name ("Thanks @Haruka") is split from its sign above.
  const names = new Set(String(text).match(/@[^\s\p{P}]+/gu)?.map(mention => mention.slice(1).toLowerCase()) ?? [])
  return rest.every(word => FILLER.has(word) || names.has(word)) && rest.length < words.length ? 'ack' : SUBSTANTIVE_KIND
}
