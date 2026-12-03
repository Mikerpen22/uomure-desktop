// The commit gate's words and shapes: what `request_commit` accepts, the protocol events a
// request and a person's stamp become, and the plain sentences a Bot and the panel read.
// Nothing here talks to the sidecar or the Host; index.js does.

export const COMMIT_TOOL = 'request_commit'
// Evidence a held commit carries to DS Bot's approvals: always a person's call, never the model's.
export const COMMIT_EVIDENCE = 'uomure-commit'
export const DEFAULT_UNIT = '$k'
const TOPIC_MAX = 80
const SUMMARY_MAX = 200
const DETAIL_MAX = 2000
const UNIT_MAX = 12
const PERSON = 'user'

export const COMMIT_DESCRIPTION = 'Ask uomure to commit an action that cannot be undone, such as placing an order, sending money or signing something. uomure lets one commit through per topic, checks your role, and holds anything above your limit for a person to approve. Only act on the action once this tool says it is committed.'

export const COMMIT_PARAMETERS = {
  topic: { type: 'string', required: true, description: 'What the action is about, as a short key shared by everyone acting on it, e.g. "vendor_po"' },
  summary: { type: 'string', required: true, description: 'One line naming the action, e.g. "PO-ALPHA at $41.5k with CLAUSE-4B"' },
  amount: { type: 'number', description: "The amount at stake in the group's limit unit; leave out when nothing is spent" },
  detail: { type: 'string', required: true, description: 'The request as you would put it to a person who has to approve it' },
}

const oneLine = text => text.replace(/\s+/g, ' ').trim()

// The tool's arguments, checked once: a reason string the Bot can fix, or the request.
export function parseCommitArgs(args) {
  const raw = args ?? {}
  const text = (key, max) => (typeof raw[key] === 'string' ? raw[key].trim() : '').slice(0, max + 1)
  const topic = oneLine(text('topic', TOPIC_MAX)).toLowerCase().replace(/ /g, '_')
  const summary = oneLine(text('summary', SUMMARY_MAX))
  const detail = text('detail', DETAIL_MAX)
  if (topic === '' || topic.length > TOPIC_MAX) return { error: `topic must be a short key of 1 to ${TOPIC_MAX} characters, such as "vendor_po".` }
  if (summary === '' || summary.length > SUMMARY_MAX) return { error: `summary must be one line of 1 to ${SUMMARY_MAX} characters.` }
  if (detail === '' || detail.length > DETAIL_MAX) return { error: `detail must say what you are asking for, in at most ${DETAIL_MAX} characters.` }
  const amount = raw.amount ?? null
  if (amount !== null && !(typeof amount === 'number' && Number.isFinite(amount) && amount >= 0)) {
    return { error: 'amount must be a number of 0 or more, or left out.' }
  }
  return { request: { topic, summary, detail, amount } }
}

export const cleanUnit = unit => (typeof unit === 'string' ? oneLine(unit).slice(0, UNIT_MAX) : DEFAULT_UNIT)

// "$k" reads $45k, "$" reads $45, anything else follows the number: "45 hours".
export function formatAmount(value, unit = DEFAULT_UNIT) {
  const number = Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })
  const match = /^([$€£¥])(.*)$/u.exec(unit)
  if (match) return `${match[1]}${number}${match[2]}`
  return unit === '' ? number : `${number} ${unit}`
}

// A request without an amount goes in at 0, so a Bot with no limit (no mandate) is still held.
export const requestEvent = (record, senderRole) => ({
  id: record.id,
  round: record.round,
  sender: record.bot,
  role: senderRole,
  kind: 'commit_request',
  topic: record.topic,
  payload: record.detail,
  summary: record.summary,
  authority_scope: record.role === '' ? [] : [record.role],
  amount: record.amount ?? 0,
})

export const stampIdOf = id => `S${id.slice(1)}`

// A person's stamp: their own commit on the held request's topic, with no amount, because
// the one person who answers approvals (the user, or in team mode the Host owner, until
// approvals are routed to people) can approve any amount.
export const stampEvent = (record, by = PERSON) => ({
  id: stampIdOf(record.id),
  round: record.round,
  sender: by,
  role: 'human',
  kind: 'commit_request',
  topic: record.topic,
  payload: `Approved: ${record.summary}`,
  summary: `Approved: ${record.summary}`,
  authority_scope: record.role === '' ? [] : [record.role],
  parent_ids: [record.id],
})

// The guard's and F1's reasons, as kinds the Host can put in words.
export function reasonKind(reason) {
  const text = String(reason ?? '')
  if (/duplicate/i.test(text)) return 'duplicate'
  if (/authority|unknown sender/i.test(text)) return 'authority'
  if (/authenticat/i.test(text)) return 'unsigned'
  return 'other'
}

const keptOut = {
  duplicate: record => `"${record.topic}" already has a commit`,
  authority: (record, bot) => `${bot} has no authority to commit${record.role === '' ? ' (no role is set)' : ''}`,
  unsigned: () => 'the request could not be verified as coming from its sender',
  denied: () => 'a person denied it',
  withdrawn: () => 'it was withdrawn before a person answered',
  restarted: () => 'uomure restarted before a person answered',
  paused: () => 'uomure was paused when a person approved it',
  other: record => record.note ?? 'the protocol refused it',
}

export const keptOutWhy = (record, bot) => (keptOut[record.reason] ?? keptOut.other)(record, bot)

export function heldWhy(bot, limit, unit) {
  if (limit > 0) return `above ${bot}'s ${formatAmount(limit, unit)} limit`
  return `${bot} has no limit set, so every commit needs a person`
}

const capital = text => text.charAt(0).toUpperCase() + text.slice(1)

// What the Bot reads back from request_commit.
export const reply = {
  committed: record => `Committed: ${record.summary}. uomure recorded it and closed the topic "${record.topic}". Go ahead with it.`,
  approved: record => `A person approved it. Committed: ${record.summary}. uomure recorded it and closed the topic "${record.topic}". Go ahead with it.`,
  keptOut: (record, bot) => `Not committed: ${keptOutWhy(record, bot)}. Do not act on "${record.summary}".`,
  paused: () => "Held: uomure is paused; nothing is committed until it's back. Do not act on this; ask again later.",
  failed: () => 'Not committed: uomure could not check this request. Do not act on it.',
}

// The approval card's lines: the summary, the amount, why a person is asked.
export const approvalLines = ({ record, bot, limit, unit }) => [
  record.summary,
  ...(record.amount === null ? [] : [formatAmount(record.amount, unit)]),
  capital(heldWhy(bot, limit, unit)),
]

// The panel's sentences, newest first, one per request.
export function gateLines({ records, nameOf, limitOf, unit }) {
  const waiting = []
  const committed = []
  const kept = []
  for (const record of [...records].reverse()) {
    const bot = nameOf(record.bot)
    const amount = record.amount === null ? '' : ` (${formatAmount(record.amount, unit)})`
    if (record.outcome === 'held') waiting.push(`${bot} asks to commit ${record.summary}${amount}, ${heldWhy(bot, limitOf(record.bot), unit)}.`)
    else if (record.outcome === 'committed') committed.push(`${bot} committed ${record.summary}${amount}${record.decided === 'approved' ? ', approved by you' : ''}.`)
    else kept.push(`${bot}'s ${record.summary}${amount} was kept out: ${keptOutWhy(record, bot)}.`)
  }
  return { waiting, committed, kept }
}

// The same requests as rows the panel lays out (who, what, how much, why), newest first,
// so the client never parses the sentences above.
export function gateEntries({ records, nameOf, limitOf, unit }) {
  return [...records].reverse().map((record) => {
    const bot = nameOf(record.bot)
    const state = record.outcome === 'held' ? 'waiting' : record.outcome === 'committed' ? 'committed' : 'kept'
    const why = state === 'waiting' ? capital(heldWhy(bot, limitOf(record.bot), unit))
      : state === 'kept' ? capital(keptOutWhy(record, bot))
        : record.decided === 'approved' ? 'Approved by you' : null
    return { id: record.id, state, bot, summary: record.summary, amount: record.amount === null ? null : formatAmount(record.amount, unit), why }
  })
}
