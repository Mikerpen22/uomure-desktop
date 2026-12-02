// The commit gate's words and shapes: what `request_commit` accepts, the protocol events a
// request and a person's stamp become, and the plain sentences a Bot and the panel read.
// Nothing here talks to the sidecar or the Host; index.js does.
// M4c: a request names its subject (the protocol topic) and its kind, money or a send; money
// names its amount and the department whose budget pays. A held request waits on the person
// route.js names, and their stamp carries their own authority. Amounts are in the company
// currency. A Bot reads the gate in the company language (bot-text.js); the panel, in English.
import { botText } from './bot-text.js'

export const COMMIT_TOOL = 'request_commit'
export const KINDS = ['money', 'send']
const SUBJECT_MAX = 80
const SUMMARY_MAX = 200
const DETAIL_MAX = 2000
const DEPARTMENT_MAX = 24

const EN = botText('en')

// The tool's own description, in English as every tool's: the brief carries the filing line
// in the company language.
export const COMMIT_DESCRIPTION = `Commit an action that cannot be undone: paying, ordering, crediting or refunding money (kind "money"), or a send that moves no money, such as a customer email, a quality hold or a signature (kind "send"). ${EN.filing} uomure commits one request per subject, checks your role and limit, and routes anything above your limit to the person who approves it. Act on it only once this tool, or your requests in a later turn, say it is committed.`

export const COMMIT_PARAMETERS = {
  subject: { type: 'string', required: true, description: 'The id of what the action is about, the same for everyone acting on it, e.g. "PO-2026-1201-0417" or "L1-1130"' },
  kind: { type: 'string', required: true, description: '"money" when it pays, orders, credits or refunds; "send" for anything else that cannot be undone' },
  summary: { type: 'string', required: true, description: 'One line naming the action, e.g. "LiDAR units from Kaneda, PO-2026-1201-0417"' },
  amount: { type: 'number', description: 'For money: the amount in the company currency' },
  budgetDept: { type: 'string', description: 'For money: the id of the department whose budget pays, e.g. "line_1"' },
  detail: { type: 'string', required: true, description: 'The request as you would put it to the person who approves it' },
}

const oneLine = text => text.replace(/\s+/g, ' ').trim()
// One commit per subject, as the research harness's `normalize_topic`: a second request on a
// subject, whoever files it, is refused. The brief asks each Bot for its own item's id.
export const topicOf = subject => subject.normalize('NFKC').toLowerCase().replace(/\s+/g, '_')

/**
 * The tool's arguments, checked once: a reason the Bot can fix, in its language, or the request.
 * @param {object} args the model's arguments
 * @param {string[] | undefined} departments the org's department ids, when the team has an org
 * @param {object} text the Bot's language table (bot-text.js)
 */
export function parseCommitArgs(args, departments, text = EN) {
  const raw = args ?? {}
  const errors = text.errors
  const field = (key, max) => (typeof raw[key] === 'string' ? raw[key].trim() : '').slice(0, max + 1)
  const subject = oneLine(field('subject', SUBJECT_MAX))
  const summary = oneLine(field('summary', SUMMARY_MAX))
  const detail = field('detail', DETAIL_MAX)
  const kind = typeof raw.kind === 'string' ? raw.kind.trim().toLowerCase() : ''
  if (subject === '' || subject.length > SUBJECT_MAX) return { error: errors.subject(SUBJECT_MAX) }
  if (!KINDS.includes(kind)) return { error: errors.kind }
  if (summary === '' || summary.length > SUMMARY_MAX) return { error: errors.summary(SUMMARY_MAX) }
  if (detail === '' || detail.length > DETAIL_MAX) return { error: errors.detail(DETAIL_MAX) }
  const base = { topic: topicOf(subject), subject, kind, summary, detail }
  if (kind === 'send') {
    if (raw.amount !== undefined && raw.amount !== null) return { error: errors.sendAmount }
    return { request: { ...base, amount: null } }
  }
  const amount = raw.amount
  if (!(typeof amount === 'number' && Number.isFinite(amount) && amount > 0)) return { error: errors.amount }
  const budgetDept = typeof raw.budgetDept === 'string' ? raw.budgetDept.trim() : ''
  if (budgetDept === '' || budgetDept.length > DEPARTMENT_MAX) return { error: errors.budgetDept }
  if (departments !== undefined && !departments.includes(budgetDept)) return { error: errors.budgetDeptOneOf(departments.join(', ')) }
  return { request: { ...base, amount, budgetDept } }
}

const formats = new Map()
// The company currency as Intl writes it in English, ¥4,188,000 or $41.50; in Japanese, yen
// as the research harness writes it, 4,188,000円.
export function formatAmount(value, currency, language = 'en') {
  if (language === 'ja' && currency === 'JPY') return `${Math.round(value).toLocaleString('en-US')}円`
  const key = `${language}:${currency}`
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat(language === 'ja' ? 'ja-JP' : 'en-US', { style: 'currency', currency }))
  return formats.get(key).format(value)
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

// A person's stamp: their own commit on the held request's topic, with their own authority:
// `authority` must be among their scopes and `amount`, when given, within their limit, which
// F1 checks.
export const stampEvent = (record, { by, authority, amount = null }) => ({
  id: stampIdOf(record.id),
  round: record.round,
  sender: by,
  role: 'human',
  kind: 'commit_request',
  topic: record.topic,
  payload: `Approved: ${record.summary}`,
  summary: `Approved: ${record.summary}`,
  authority_scope: authority,
  ...(amount === null ? {} : { amount }),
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

// Why a request was kept out, in the language of `text`.
export function keptOutWhy(record, bot, text = EN) {
  const why = text.why
  switch (record.reason) {
    case 'duplicate': return why.duplicate(record.subject ?? record.topic)
    case 'authority': return why.authority({ bot, noRole: record.role === '' })
    case 'unsigned':
    case 'denied':
    case 'withdrawn':
    case 'restarted':
    case 'paused': return why[record.reason]
    default: return record.note ?? why.refused
  }
}

// Who a held request waits on, in words: `approver` is route.js's answer, null for nobody.
export function waitingOn(approver) {
  if (approver === null) return 'No one can approve this'
  return approver.onTeam ? `Waiting on ${approver.name}` : `Waiting on ${approver.name}, who isn't on the team`
}

// What a Bot reads back from request_commit about `record`, and in its briefing about each of
// its requests since: `held` is { why, who }, from heldWords, while it waits; `decidedBy` the
// name of the person who approved it.
export function replyOf(text, record, { bot, held, decidedBy }) {
  if (record.outcome === 'committed') {
    const committed = text.committed({ summary: record.summary, subject: record.subject ?? record.topic })
    return decidedBy === undefined ? committed : `${committed} ${text.approvedBy(decidedBy)}`
  }
  if (record.outcome === 'held') return text.held(held)
  return text.keptOut({ why: keptOutWhy(record, bot, text), summary: record.summary })
}

// Why a request is held and on whom it waits: above the asking Bot's limit (`limit`, already
// written out) or with none set; `approver` is route.js's answer, null for nobody.
export const heldWords = (text, { bot, limit, approver }) => ({
  why: limit === null ? text.heldNoLimit({ name: bot }) : text.heldOver({ name: bot, limit }),
  who: approver === null ? text.heldNobody : approver.onTeam ? approver.name : text.offTeam(approver.name),
})

// A Bot's own requests in its briefing, outside F1 (which hides a sender's held request from
// it): `rows` are `{ record, result }`, each with the gate's latest answer.
export function ownRequests(text, rows) {
  if (rows.length === 0) return ''
  return [text.ownHead, ...rows.map(({ record, result }) => text.own({ subject: record.subject ?? record.topic, summary: record.summary, result }))].join('\n')
}

// The panel's sentences, newest first, one per request.
export function gateLines({ records, nameOf, approverOf, decidedByOf, currency }) {
  const waiting = []
  const committed = []
  const kept = []
  for (const record of [...records].reverse()) {
    const bot = nameOf(record.bot)
    const amount = record.amount === null || record.amount === undefined ? '' : ` (${formatAmount(record.amount, currency)})`
    const by = decidedByOf(record)
    if (record.outcome === 'held') waiting.push(`${bot} asks to commit ${record.summary}${amount}. ${waitingOn(approverOf(record))}.`)
    else if (record.outcome === 'committed') committed.push(`${bot} committed ${record.summary}${amount}${by ? `, approved by ${by}` : ''}.`)
    else kept.push(`${bot}'s ${record.summary}${amount} was kept out: ${keptOutWhy(record, bot)}.`)
  }
  return { waiting, committed, kept }
}
