// Added for uomure: an empty, loading or failed view, and a toast, lead with Chief's eyes; only a
// failure links to its details.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const bundle = await build({
  stdin: { contents: "export { InkState } from './src/client/ink-state.js'; export { ChiefMark } from './src/client/mark.js'; export { ErrorToast } from './src/client/feedback.js'", resolveDir: dirname(dirname(fileURLToPath(import.meta.url))) },
  bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent',
  external: ['react', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives'],
})
const module = { exports: {} }
const react = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
  createContext: value => ({ value }), useContext: ctx => ctx.value, useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
  useRef: current => ({ current }), useEffect: () => {}, useLayoutEffect: () => {}, useMemo: make => make(), useCallback: fn => fn, Fragment: 'fragment',
}
runInNewContext(bundle.outputFiles[0].text, { module, exports: module.exports, require: name => (name === 'react' ? react : {}), setTimeout, clearTimeout })
const { InkState, ChiefMark, ErrorToast } = module.exports
const art = mark => mark.children[0].props.dangerouslySetInnerHTML.__html

test('a state view is Chief with the eyes of what happened, a line, and at most one action', () => {
  const done = InkState({ state: 'done', title: 'Nothing waits for you', line: 'Approvals and questions land here.' })
  const [mark, title, line, action] = done.children
  assert.equal(mark.type, ChiefMark)
  assert.deepEqual([mark.props.state, mark.props.size], ['done', 72])
  assert.deepEqual([title.children, line.children, action], [['Nothing waits for you'], ['Approvals and questions land here.'], null])
  assert.equal(done.props.role, 'status')
  assert.equal(InkState({ state: 'failed', title: 'Can’t reach the engine' }).props.role, 'alert')
  // Each state draws its own eyes.
  const eyes = ['idle', 'working', 'alert', 'done', 'failed'].map(state => art(ChiefMark({ state, size: 72 })))
  assert.equal(new Set(eyes).size, eyes.length)
})

test('a toast leads with Chief: blocked eyes and details for a failure, open eyes and no details for a notice', () => {
  const toastOf = toast => ErrorToast({ useUi: pick => pick({ toast }), actions: {} })
  const failed = toastOf({ text: 'Could not save', token: 1, failed: true })
  assert.equal(failed.children[0].type, ChiefMark)
  assert.equal(failed.children[0].props.state, 'failed')
  assert.equal(failed.children.filter(Boolean).some(child => child.props?.className === 'bt-toast-link'), true)
  const notice = toastOf({ text: 'Copied command', token: 2 })
  assert.equal(notice.children[0].props.state, 'idle')
  assert.equal(notice.children.filter(Boolean).some(child => child.props?.className === 'bt-toast-link'), false)
})
