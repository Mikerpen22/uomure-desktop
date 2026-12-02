// Added for uomure (M4c): what a member reads of the room on one thread. F1 compiles a
// member's context from every event the member may see, across all threads; the member's
// turn on thread T keeps only the rows whose events every reader of T may read. A row is
// one event (`[#G5 t:G5] …` or `#G7 t:G5 …`) and may name others by id (`#G3`); it stays
// only when every event it names is allowed. A row that names no event is left out.
import { countTokens } from './context.js'

// Event ids: G<seq>, G<seq>.<n>, either with ~Department~; C<n> and S<n> for commits and
// stamps; N<rev> for a room's standing notice.
const ID = /#([A-Z]\d+(?:\.\d+)?(?:~[^~\s]*~)?)/g
const HEAD = /^\[?#([A-Z]\d+(?:\.\d+)?(?:~[^~\s]*~)?)[\s\]]/

/**
 * @param {object} compiled the sidecar's compile_context reply
 * @param {(eventId: string) => boolean} allowed whether every reader of the thread may read an event
 * @returns {object} the reply with only the allowed rows, their ids and what is said about them
 */
export function threadView(compiled, allowed) {
  const rows = compiled.text ? compiled.text.split('\n') : []
  const kept = rows.filter((row) => {
    if (!HEAD.test(row)) return false
    return [...row.matchAll(ID)].every(match => allowed(match[1]))
  })
  const text = kept.join('\n')
  const ids = (compiled.ids ?? []).filter(id => allowed(id) && kept.some(row => row.includes(`#${id}`)))
  const keptOut = compiled.kept_out ?? { private: [], forged: [], commits: [], folded: 0 }
  // What the protocol kept from the member is said in the lens (lens.js), which quotes it
  // only to someone who may read it; the model never reads `about`.
  const about = Object.fromEntries(Object.entries(compiled.about ?? {}).filter(([id]) => allowed(id) || keptOut.private.includes(id)))
  return {
    ...compiled,
    text,
    ids,
    about,
    // Another thread's forged lines and kept-out commits are that thread's to show.
    kept_out: { ...keptOut, forged: keptOut.forged.filter(allowed), commits: keptOut.commits.filter(allowed) },
    included: ids.length,
    used_tokens: countTokens(text),
    omitted: (compiled.omitted ?? 0) + (compiled.included ?? 0) - ids.length,
  }
}
