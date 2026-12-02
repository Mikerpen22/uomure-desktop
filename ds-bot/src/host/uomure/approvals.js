// Added for uomure (M4c): commit requests and the people who approve them. A member's
// `request_commit` goes through F1's gate: committed, kept out, or held. A held request waits,
// across restarts, on the person route.js names; their stamp in the chat (`uomure-stamp`) is
// the only one that counts, and it carries their own authority to F1. A member reads the
// gate's answers, then and in each later briefing, in the company language (bot-text.js);
// the chat's cards and the panel are in English.
import { defineTool } from '@deepseek-ai/dsh-tools'
import { covers } from './audience.js'
import { botText } from './bot-text.js'
import { SOLO } from './context.js'
import {
  COMMIT_DESCRIPTION, COMMIT_PARAMETERS, COMMIT_TOOL,
  formatAmount, heldWords, parseCommitArgs, reasonKind, replyOf, requestEvent, stampEvent, waitingOn,
} from './gate.js'
import { approverOf } from './route.js'
import { canRead } from './sight.js'

// A member's latest requests its briefing lists.
const OWN_SHOWN = 6
// Decided requests the chat's approval cards keep showing, after the decision.
const DECIDED_SHOWN_MS = 10 * 60 * 1000
const output = { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] }
const invalid = message => Object.assign(new Error(message), { code: 'bot/invalid' })

export function createApprovals({ rt, team, threads, isOn, settingsOf, recordsOf, save, putRecord, serial, ready, call, roundOf, ownerOf, roleOf, limitOf, roomRole, whenLive, scheduleRefresh }) {
  const directoryOf = () => (team.on() ? team.people.directory() : undefined)
  const currency = () => team.people.currency()
  const language = () => team.people.language()
  // A person's name in the org, the team, or as DS Bot's one user.
  const personName = id => team.people.directory().people.get(id)?.name ?? team.people.person(id)?.name ?? (id === ownerOf().id ? ownerOf().name : 'Someone')
  const botName = id => rt.botOf(id)?.name ?? 'A former member'

  // Who approves a held request now: the person route.js names in the org, or, while there
  // is no org, the Host owner (or the one user). Null when nobody covers it. Worked out on
  // each read, so a change to the org or the team applies at once.
  const approverFor = (record) => {
    const directory = directoryOf()
    if (directory === undefined || directory.departments.size === 0) return { id: ownerOf().id, name: ownerOf().name, onTeam: true, routed: false }
    const found = approverOf({ kind: record.kind ?? 'money', amount: record.amount ?? 0, budgetDept: record.budgetDept, rootBy: record.rootBy }, directory)
    return found === null ? null : { id: found.id, name: found.name, title: found.title, onTeam: found.onTeam, routed: true }
  }
  // The stamp's sender and authority: a routed approver's own departments and limit, which F1
  // checks; else the one who answers every approval, as before the org.
  const stampOf = (record, approver) => (approver.routed
    ? { by: approver.id, authority: record.kind === 'send' ? ['org'] : [record.budgetDept], amount: record.kind === 'send' ? null : record.amount }
    : { by: approver.id, authority: record.role === '' ? [] : [record.role] })
  // A committed record's stamp when it is sent again: its approver's, or the owner's for one
  // committed without a person or before M4c.
  const replayStamp = record => stampEvent(record, record.decidedBy !== undefined && record.stamp !== undefined
    ? { by: record.decidedBy, ...record.stamp }
    : { by: ownerOf().id, authority: record.role === '' ? [] : [record.role] })

  // What the gate says to a member about its request, in the company language.
  const answerOf = (room, record) => {
    const text = botText(language())
    const limit = limitOf(room, record.bot)
    return replyOf(text, record, {
      bot: botName(record.bot),
      held: record.outcome === 'held' ? heldWords(text, { bot: botName(record.bot), limit: limit > 0 ? formatAmount(limit, currency(), language()) : null, approver: approverFor(record) }) : undefined,
      decidedBy: record.decidedBy === undefined ? undefined : personName(record.decidedBy),
    })
  }

  // The author of a thread's first line: a send in it waits on them.
  async function rootOf(room, threadId) {
    const seq = Number(/^G(\d+)$/.exec(threadId ?? '')?.[1])
    if (!Number.isInteger(seq)) return undefined
    const line = (room.log ?? []).find(item => item.seq === seq) ?? await rt.groupLine?.(room.id, seq).catch(() => undefined)
    return line === undefined || line.botId !== undefined ? undefined : line.personId ?? ownerOf().id
  }

  // The gate's first answer to a request: committed, kept out, or held for a person.
  async function gate(room, bot, request) {
    await ready(room)
    const next = (settingsOf(room).next ?? 0) + 1
    // The thread of the turn asking, as for the member's lines; none when it cannot be placed.
    const turn = threads.liveTurn(room, bot.id)
    const placed = threads.placeMember(room, bot.id, turn)
    const rootBy = request.kind === 'send' ? await rootOf(room, placed.threadId) : undefined
    const record = {
      id: `C${next}`, bot: bot.id, role: roleOf(room, bot), round: roundOf(room), ...request, ...placed,
      ...(rootBy === undefined ? {} : { rootBy }), ...(turn === undefined ? {} : { turn }),
    }
    const result = await call('commit', { room: room.id, event: requestEvent(record, roomRole(room, bot.id)) })
    const kind = reasonKind(result.reason)
    const decided = result.outcome === 'committed' || result.outcome === 'held'
      ? { ...record, outcome: result.outcome, ...(result.outcome === 'held' ? { heldAt: Date.now() } : {}) }
      : { ...record, outcome: 'kept', reason: kind, ...(kind === 'other' ? { note: String(result.reason).slice(0, 200) } : {}) }
    await save(room, { next, commits: [...recordsOf(room), decided] })
    return decided
  }

  // The approver's answer to a held request, recorded by the protocol: their stamp carries
  // their own authority, so F1 checks it again.
  async function decide(room, record, approver, approved) {
    await ready(room)
    const decision = { decidedBy: approver.id, decidedAt: Date.now() }
    if (!approved) {
      await call('decide', { room: room.id, request: record.id, approved: false })
      return { ...record, outcome: 'kept', reason: 'denied', decided: 'denied', ...decision }
    }
    const { by, ...stamp } = stampOf(record, approver)
    const result = await call('decide', { room: room.id, request: record.id, approved: true, stamp: stampEvent(record, { by, ...stamp }) })
    if (result.outcome === 'committed') return { ...record, outcome: 'committed', decided: 'approved', ...decision, stamp: { authority: stamp.authority, amount: stamp.amount ?? null } }
    const kind = reasonKind(result.reason)
    return { ...record, outcome: 'kept', reason: kind, decided: 'approved', ...decision, ...(kind === 'other' ? { note: String(result.reason).slice(0, 200) } : {}) }
  }

  // A person's stamp from the chat: only the person the request waits on may give it.
  async function stamp(room, person, body) {
    if (!isOn(room)) throw Object.assign(new Error('This group does not run uomure'), { code: 'bot/refused' })
    if (typeof body.approve !== 'boolean') throw invalid('approve must be true or false')
    const stamper = person ?? (team.on() ? team.people.hostOwner() : undefined) ?? SOLO
    const final = await serial(room, async () => {
      const record = recordsOf(room).find(item => item.id === body.commitId)
      // A request on a thread the person cannot read is not theirs to know of.
      if (record === undefined || (person !== undefined && (typeof record.threadId !== 'string' || !canRead(person.departments, record.scope ?? [])))) {
        throw Object.assign(new Error('No such request'), { code: 'bot/not-found' })
      }
      if (record.outcome !== 'held') throw Object.assign(new Error('This request was already decided'), { code: 'bot/refused' })
      const approver = approverFor(record)
      if (approver === null || !approver.onTeam || approver.id !== stamper.id) {
        throw Object.assign(new Error(approver === null ? 'No one can approve this' : `Only ${approver.name} can approve this`), { code: 'bot/forbidden' })
      }
      const decided = await decide(room, record, approver, body.approve)
      await putRecord(room, decided)
      return decided
    })
    team.audit.record({
      actor: stamper.id,
      action: body.approve ? 'commit-approve' : 'commit-deny',
      target: `${room.id}:${final.id}`,
      detail: { subject: final.subject ?? final.topic, amount: final.amount ?? null, outcome: final.outcome },
    })
    scheduleRefresh(room)
  }

  async function requestCommit(args, exec) {
    await rt.load()
    const text = botText(language())
    const owner = rt.groupOwners?.get(exec.agent?.id)
    const room = rt.roomOf(owner?.roomId)
    const bot = rt.botOf(owner?.botId)
    if (!isOn(room) || bot === undefined) return text.notHere
    const departments = directoryOf()?.departments
    const parsed = parseCommitArgs(args, departments?.size > 0 ? [...departments.keys()] : undefined, text)
    if (parsed.error !== undefined) return text.invalid(parsed.error)
    if (!(await whenLive())) return text.paused
    let record
    try {
      record = await serial(room, () => gate(room, bot, parsed.request))
    } catch (error) {
      return error?.code === 'uomure/paused' ? text.paused : text.failed
    }
    scheduleRefresh(room)
    return answerOf(room, record)
  }
  rt.addTeamTool?.(defineTool({ name: COMMIT_TOOL, description: COMMIT_DESCRIPTION, parameters: COMMIT_PARAMETERS, output, execute: requestCommit }))

  // A member's latest requests on threads every reader of `audience` may read, with the
  // gate's latest answer to each, for its briefing: F1 hides a sender's own held request.
  const ownRows = (room, botId, audience) => recordsOf(room)
    .filter(record => record.bot === botId && typeof record.threadId === 'string' && covers(audience, record.scope ?? []))
    .slice(-OWN_SHOWN)
    .map(record => ({ record, result: answerOf(room, record) }))

  // The chat's approval cards a person sees: requests still held, and those decided in the
  // last few minutes, on threads the person can read. `mine` marks the ones they approve.
  const cardsOf = (room, person) => {
    const viewer = person?.id ?? ownerOf().id
    const now = Date.now()
    return recordsOf(room)
      .filter(record => (record.outcome === 'held' || (record.decidedAt !== undefined && now - record.decidedAt < DECIDED_SHOWN_MS))
        && (person === undefined || (typeof record.threadId === 'string' && canRead(person.departments, record.scope ?? []))))
      .map((record) => {
        const approver = record.outcome === 'held' ? approverFor(record) : undefined
        return {
          id: record.id,
          bot: record.bot,
          summary: record.summary,
          amount: record.amount === null || record.amount === undefined ? null : formatAmount(record.amount, currency()),
          state: record.outcome === 'held' ? 'held' : record.outcome === 'committed' ? 'approved' : record.decided === 'denied' ? 'denied' : 'kept',
          ...(approver === undefined ? {} : { waiting: waitingOn(approver), mine: approver !== null && approver.onTeam && approver.id === viewer }),
          ...(record.decidedBy === undefined ? {} : { decidedBy: personName(record.decidedBy), decidedAt: record.decidedAt }),
        }
      })
  }

  return { approverFor, replayStamp, stamp, ownRows, cardsOf, directoryOf, currency, language, personName }
}
