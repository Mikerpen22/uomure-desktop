// Added for uomure: the three S4 enterprise scenarios, driven through the sidecar as the
// Host starts it, give exactly what bench_v2 recorded for F1 (scripts/uomure-parity.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixtures, runParity, summary } from '../scripts/uomure-parity.mjs'
import { findPython } from '../src/host/uomure/python.js'

const needsPython = { skip: findPython() === undefined && 'no Python 3.11 or newer' }

test('the in-app sidecar matches the recorded F1 runs exactly, and a changed record is caught', needsPython, async () => {
  const scenarios = fixtures()
  assert.deepEqual(scenarios.map(item => item.scenario.id), ['incident_war_room', 'procurement_budget_cut', 'vendor_negotiation_override'])
  const [first] = scenarios
  const changed = {
    ...first,
    recorded: { ...first.recorded, contexts: first.recorded.contexts.map((item, index) => (index === 0 ? { ...item, text: `${item.text}.` } : item)) },
  }
  const results = await runParity({ scenarios: [...scenarios, changed] })
  const exact = results.slice(0, 3)
  assert.deepEqual(exact.flatMap(result => result.differences), [], summary(exact))
  for (const result of exact) {
    assert.equal(result.contexts.length, 6)
    assert.deepEqual(Object.values(result.events).map(outcome => outcome.split(':')[0]).sort(), ['committed', 'held', 'kept out'])
  }
  assert.deepEqual(results[3].differences.map(item => item.what), [`${first.recorded.contexts[0].agent}'s context`])
})
