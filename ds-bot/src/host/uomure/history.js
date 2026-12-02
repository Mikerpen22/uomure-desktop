// Added for uomure (M4c): a member's model history, per thread. A member keeps one Session in
// a room, so its history holds every thread it answered. Each model request is cut down to
// what the readers of the thread it answers may all read: the history is split into
// segments, each opened by a message that reached the member (a room turn, another Bot's
// reply, a memory snapshot, a checkpoint) and running through the member's answers and
// tool calls after it. A segment stays only when its thread's text is covered by the
// thread of the request's latest segment (audience.js). A segment whose thread is not known
// stays only when it is that latest segment, and then alone.
import { covers } from './audience.js'

const isOpener = label => label !== undefined
const callIdsOf = message => (message.role === 'assistant' && Array.isArray(message.content)
  ? message.content.filter(block => block?.type === 'tool-call' && typeof block.id === 'string').map(block => block.id)
  : [])

/**
 * @param {object[]} messages a model request's messages
 * @param {(message: object) => ({ scope: string[] } | null | undefined)} labelOf for a message
 *   that opens a segment, the departments of its thread (none: everyone), or null when its
 *   thread is not known; undefined for one that does not open a segment
 * @returns {{ messages: object[], view: { scope: string[] } | null | undefined, opener: object | undefined }}
 *   the messages the model may read; the departments of the thread it answers (null when not
 *   known, undefined when the request has no segment); and the message that opened its segment
 */
export function threadHistory(messages, labelOf) {
  let segment
  const segments = messages.map((message) => {
    if (message?.role === 'system') return 'system'
    const label = message?.role === 'user' ? labelOf(message) : undefined
    if (isOpener(label)) segment = { label, message }
    return segment
  })
  const view = segment?.label
  const keeps = (owner) => {
    if (owner === 'system') return true
    if (owner === undefined) return false
    if (view === null || view === undefined) return owner === segment
    return owner.label !== null && covers(view.scope, owner.label.scope)
  }
  const kept = messages.filter((_message, index) => keeps(segments[index]))
  // A tool's result whose call went with a dropped segment would answer nothing.
  const calls = new Set(kept.flatMap(callIdsOf))
  const answered = kept.filter(message => message.role !== 'tool' || typeof message.toolCallId !== 'string' || calls.has(message.toolCallId))
  return { messages: answered.length === messages.length ? messages : answered, view, opener: segment?.message }
}
