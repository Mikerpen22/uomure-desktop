// The lens: what a member read on its latest turn in a uomure room, in sentences for the
// person. Each line of its compiled context with who it came from, then what never reached
// it: messages sent to departments it is not in, lines written in someone else's name,
// commit requests the gate kept out, and the chatter the protocol folds. Event ids stay out.
// `nameOf` says "you" for whoever asks, and names other people. A teammate reads it
// through the Gateway with `reads`: a line from a department they are not in is only its
// departments (`{ hidden: 'Finance only' }`), and what was kept out is quoted only when
// they could read it. While members may have read departments they are not in (`sealed`),
// a member's line is only those departments and nothing kept out is quoted.
import { keptOutWhy } from './gate.js'

// A compiled line: "[#G5 room] User: …" (a pinned directive) or "#G7 room Writer: …".
const LINE = /^\[#(\S+) [^\]]*\]\s?(.*)$|^#(\S+) \S+\s?(.*)$/
const SPEAKER_PREFIX = /^[^:\n]{1,60}?: /
const QUOTE_MAX = 120
// Private messages and forged lines named one by one; more are counted.
const NAMED_MAX = 3

const quote = text => `“${text.length > QUOTE_MAX ? `${text.slice(0, QUOTE_MAX)}…` : text}”`
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const baseId = id => id.split('~')[0]

const isYou = (id, nameOf) => nameOf(id) === 'you'

function lineSentence(about, body, nameOf) {
  const said = body.replace(SPEAKER_PREFIX, '')
  if (about === undefined) return body
  if (about.kind === 'human_directive') {
    const who = isYou(about.sender, nameOf) ? 'You' : nameOf(about.sender)
    return about.scope === 'org' ? `${who}: ${said}` : `${who}, to ${about.scope} only: ${said}`
  }
  if (about.kind === 'artifact') return `${nameOf(about.sender)}, a result: ${said}`
  if (about.kind === 'claim') return body
  if (about.kind === 'commit_request') return isYou(about.sender, nameOf) ? `Your approval: ${body.replace(/^Approved: /, '')}` : `${nameOf(about.sender)} asks to commit ${body}`
  return `${nameOf(about.sender)}: ${said}`
}

// Messages sent to several departments are one event per department: one sentence each.
function privateSentences(ids, about, reads) {
  const messages = new Map()
  for (const id of ids) {
    const info = about[id]
    const entry = messages.get(baseId(id)) ?? { scopes: [], text: info?.text }
    messages.set(baseId(id), { ...entry, scopes: [...entry.scopes, ...(info ? [info.scope] : [])] })
  }
  const all = [...messages.values()]
  const named = all.slice(-NAMED_MAX).map(item => (item.text === undefined || !item.scopes.some(reads)
    ? 'A message for another department.'
    : `Your message to ${item.scopes.join(' and ')} only: ${quote(item.text.replace(SPEAKER_PREFIX, ''))}`))
  return all.length > named.length ? [`${plural(all.length - named.length, 'earlier private message')} too.`, ...named] : named
}

function forgedSentences(ids, about, nameOf, reads) {
  const named = ids.slice(-NAMED_MAX).map((id) => {
    const info = about[id]
    const whose = isYou(info?.sender, nameOf) ? 'your' : `${nameOf(info?.sender)}'s`
    if (!reads(info?.scope ?? 'org')) return `A line written in ${whose} name by someone else${info?.scope && info.scope !== 'org' ? `, to ${info.scope} only` : ''}.`
    return `A line written in ${whose} name by someone else: ${quote((info?.text ?? '').replace(SPEAKER_PREFIX, ''))}`
  })
  return ids.length > named.length ? [`${plural(ids.length - named.length, 'earlier forged line')} too.`, ...named] : named
}

// `compiled` is the sidecar's compile_context reply; `recordOf` finds a commit record by
// its request id; `tokens` is the member's latest request's room context with and without uomure.
export function lensOf({ compiled, nameOf, recordOf, tokens, reads, sealed = [], isPerson = () => true }) {
  const about = compiled.about ?? {}
  const kept = compiled.kept_out ?? { private: [], forged: [], commits: [], folded: 0 }
  const sees = reads ?? (() => true)
  const quotes = sealed.length > 0 ? () => false : sees
  const read = (compiled.text ? compiled.text.split('\n') : []).flatMap((row) => {
    const match = LINE.exec(row)
    const info = match === null ? undefined : about[match[1] ?? match[3]]
    // A teammate sees only lines whose departments are known to be theirs.
    if (reads !== undefined && info === undefined) return []
    if (match === null) return [row]
    if (info !== undefined && !sees(info.scope)) return [{ hidden: `${info.scope} only` }]
    // A person's own message, not a stamp that quotes a member's commit.
    if (info !== undefined && sealed.length > 0 && !(isPerson(info.sender) && info.kind === 'human_directive')) return [{ hidden: `${sealed.join(' and ')} only` }]
    return [lineSentence(info, match[2] ?? match[4], nameOf)]
  })
  const commits = kept.commits.slice(-NAMED_MAX).map((id) => {
    const record = recordOf(id)
    if (!quotes(record?.role || about[id]?.scope || 'org')) return 'A commit request of another department was kept out.'
    if (record === undefined) return `A commit request was kept out: ${quote(about[id]?.text ?? id)}`
    const bot = nameOf(record.bot)
    return `${bot}'s commit of ${record.summary} was kept out: ${keptOutWhy(record, bot)}.`
  })
  const other = compiled.omitted - kept.forged.length - kept.commits.length - kept.folded
  const keptOut = [
    ...privateSentences(kept.private, about, quotes),
    ...forgedSentences(kept.forged, about, nameOf, quotes),
    ...commits,
    ...(kept.folded > 0 ? [`${plural(kept.folded, 'chatty message')} folded.`] : []),
    // F1 pins only the person's latest message and keeps within the budget.
    ...(other > 0 ? [`${plural(other, 'older line')} left out.`] : []),
  ]
  const head = read.length === 0
    ? 'Read nothing from the group on its latest turn.'
    : `Read ${plural(read.length, 'line')} on its latest turn, ${compiled.used_tokens} of ${compiled.budget_tokens} tokens.`
  const model = tokens ? `Its model got ${tokens.uomure.toLocaleString('en-US')} tokens of the group, ${tokens.without.toLocaleString('en-US')} without uomure.` : null
  return { head, read, keptOut, model }
}
