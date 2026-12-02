// Added for uomure: a Bot's name is drawn in the text's ink, never in its stored color.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadClientBundle, makeStatefulReact } from './stateful-react.js'

async function load() {
  const code = await loadClientBundle("export { ApprovalCard } from './src/client/member-status.js'")
  const harness = makeStatefulReact()
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', code)(mod, mod.exports, id => (id === 'react-dom' ? { createPortal: el => el } : harness.React))
  return { harness, ...mod.exports }
}

function findAll(node, match, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, match, out)
    return out
  }
  if (!node || typeof node !== 'object') return out
  if (match(node)) out.push(node)
  findAll(node.children ?? [], match, out)
  return out
}

const rose = { id: 'b1', name: 'Mina', color: 'rose', avatar: { shape: 'whale', color: 'rose' } }
const actions = { answerApproval: () => {}, reportError: () => {} }

for (const [kind, approval] of [
  ['a tool approval', { id: 'a1', tool: 'bash', at: 1, answerable: true, detail: { text: 'ls' } }],
  ['a held uomure commit', { id: 'a2', tool: 'request_commit', at: 1, answerable: true, reason: 'Pay Acme\n$40k\nNo limit set' }],
]) {
  test(`${kind} names its Bot in ink, not in the Bot's color`, async () => {
    const { harness, ApprovalCard } = await load()
    const tree = harness.render(harness.React.createElement(ApprovalCard, { approval, bot: rose, actions, showBot: true }))
    const [who] = findAll(tree, node => node.props?.className === 'bt-mw-who')
    assert.ok(who, 'the card names its Bot')
    assert.equal(who.props.style?.color, undefined)
  })
}
