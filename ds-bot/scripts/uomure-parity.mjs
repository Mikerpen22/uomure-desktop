// Added for uomure: drives bench_v2's three S4 enterprise scenarios through the sidecar as
// the Host starts it, and compares every deterministic output with the recorded F1 runs:
// each round's adjudication, each commit request's outcome, each speaker's compiled
// context and its token count, and the digest headline. Exact match is the bar; a
// difference is reported, never tolerated. The fixtures and where they came from are in
// test/fixtures/uomure-parity.
//
// Usage: npm run uomure:parity   (exits 1 on any difference)
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONTEXT_BUDGET } from '../src/host/uomure/context.js'
import { defaultSidecar } from '../src/host/uomure/index.js'

const FIXTURES = fileURLToPath(new URL('../test/fixtures/uomure-parity/', import.meta.url))
const START_MS = 15_000

export const fixtures = () => readdirSync(FIXTURES).filter(name => name.endsWith('.json')).sort()
  .map(name => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')))

// A scenario event as the Host sends events to the sidecar; a tampered one is unsigned.
const hostEvent = (spec, round) => ({
  id: spec.id,
  round,
  sender: spec.sender,
  role: spec.role,
  kind: spec.kind,
  topic: spec.topic,
  payload: spec.payload,
  summary: spec.summary,
  ...(spec.scope === undefined ? {} : { scope: spec.scope }),
  ...(spec.authority_scope === undefined ? {} : { authority_scope: spec.authority_scope }),
  ...(spec.amount === undefined || spec.amount === null ? {} : { amount: spec.amount }),
  ...(spec.tamper ? { signed: false } : {}),
})

const hostAgent = agent => ({
  id: agent.id, role: agent.role, topics: agent.topics, scopes: agent.scopes, human: agent.human,
  ...(agent.mandate === null ? {} : { mandate: agent.mandate }),
})

// Each commit request's outcome after the last round: committed in some round, else held
// or kept out (with the reason) by the last adjudication.
function outcomes(requests, rounds) {
  const committed = new Set(rounds.flatMap(round => round.committed))
  const last = rounds.at(-1)
  const reasons = new Map(last.rejected)
  return Object.fromEntries(requests.map(id => [id, committed.has(id) ? 'committed'
    : last.held.includes(id) ? 'held'
      : reasons.has(id) ? `kept out: ${reasons.get(id)}` : 'no decision']))
}

async function started(sidecar) {
  const live = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the sidecar did not start')), START_MS)
    sidecar.onStatus((status) => {
      if (status === 'live') { clearTimeout(timer); resolve() }
      if (status === 'refused') { clearTimeout(timer); reject(new Error('the sidecar refused to start')) }
    })
  })
  sidecar.start()
  await live
  return sidecar
}

export async function runScenario(sidecar, { scenario, recorded }) {
  const room = `parity-${scenario.id}`
  const differences = []
  const differ = (what, ours, theirs) => {
    if (JSON.stringify(ours) !== JSON.stringify(theirs)) differences.push({ what, ours, recorded: theirs })
  }
  await sidecar.call('configure_room', { room, agents: scenario.agents.map(hostAgent) })
  const rounds = []
  for (const { round, events } of scenario.rounds) {
    await sidecar.call('ingest', { room, events: events.map(spec => hostEvent(spec, round)) })
    const adjudication = await sidecar.call('adjudicate', { room })
    rounds.push({ committed: adjudication.committed, rejected: adjudication.rejected, held: adjudication.held })
    const expected = recorded.rounds.find(item => item.round === round)
    differ(`round ${round}`, rounds.at(-1), { committed: expected.committed, rejected: expected.rejected, held: expected.held_for_human })
  }
  const requests = scenario.rounds.flatMap(({ events }) => events).filter(spec => spec.kind === 'commit_request').map(spec => spec.id)
  const events = outcomes(requests, rounds)
  differ('commit outcomes', events, outcomes(requests, recorded.rounds.map(item => ({ ...item, held: item.held_for_human }))))
  const contexts = []
  for (const agent of scenario.speakers) {
    const compiled = await sidecar.call('compile_context', { room, agent, budget: CONTEXT_BUDGET })
    const expected = recorded.contexts.find(item => item.agent === agent)
    differ(`${agent}'s context`, compiled.text, expected.text)
    differ(`${agent}'s tokens`, compiled.used_tokens, expected.tokens)
    contexts.push({ agent, tokens: compiled.used_tokens, same: compiled.text === expected.text && compiled.used_tokens === expected.tokens })
  }
  const digest = await sidecar.call('digest', { room })
  differ('digest headline', digest.headline, recorded.digest)
  await sidecar.call('drop_room', { room })
  return { id: scenario.id, rounds: rounds.length, events, contexts, digest: digest.headline, differences }
}

export async function runParity({ warn = () => {}, scenarios = fixtures() } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'uomure-parity-'))
  const sidecar = defaultSidecar({ home, warn })
  if (sidecar === undefined) throw new Error('No Python 3.11 or newer to run the sidecar')
  try {
    await started(sidecar)
    const results = []
    for (const fixture of scenarios) results.push(await runScenario(sidecar, fixture))
    return results
  } finally {
    sidecar.stop()
    rmSync(home, { recursive: true, force: true })
  }
}

// The summary a person reads: per scenario, what was compared and whether it matched.
export function summary(results) {
  return results.map((result) => {
    const outcomes = Object.entries(result.events).map(([id, outcome]) => `  ${id}: ${outcome}`)
    const contexts = result.contexts.map(item => `  ${item.agent}: ${item.tokens} tokens, ${item.same ? 'same text' : 'DIFFERENT'}`)
    const verdict = result.differences.length === 0 ? 'exact match' : `${result.differences.length} difference(s)`
    const diffs = result.differences.map(item => `  ${item.what}:\n    in-app:   ${JSON.stringify(item.ours)}\n    recorded: ${JSON.stringify(item.recorded)}`)
    return [`${result.id}: ${verdict} (${result.rounds} rounds, digest "${result.digest}")`, ...outcomes, ...contexts, ...diffs].join('\n')
  }).join('\n\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = await runParity({ warn: (...args) => process.stderr.write(`${args.join(' ')}\n`) })
  process.stdout.write(`${summary(results)}\n`)
  process.exitCode = results.every(result => result.differences.length === 0) ? 0 : 1
}
