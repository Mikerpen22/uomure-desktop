// Added for uomure: a message's department lock names each department with its creature.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const bundle = await build({
  stdin: { contents: "export { UomureLock } from './src/client/uomure-audience.js'; export { DepartmentMark } from './src/client/mark.js'", resolveDir: dirname(dirname(fileURLToPath(import.meta.url))) },
  bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent',
  external: ['react', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives'],
})
const module = { exports: {} }
const react = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
  createContext: value => ({ value }), useContext: ctx => ctx.value, useState: initial => [initial, () => {}],
  useRef: current => ({ current }), useEffect: () => {}, useLayoutEffect: () => {}, useMemo: make => make(), useCallback: fn => fn, Fragment: 'fragment',
}
runInNewContext(bundle.outputFiles[0].text, { module, exports: module.exports, require: name => (name === 'react' ? react : {}), setTimeout, clearTimeout })
const { UomureLock, DepartmentMark } = module.exports

test('a lock names its departments in a sentence, each beside its creature', () => {
  const lock = UomureLock({ scope: ['Finance', 'Legal', 'Sales'] })
  assert.equal(lock.props.title, 'Only Finance and Legal and Sales can read this')
  const named = lock.children.filter(child => child?.props?.className === 'bt-dept')
  assert.deepEqual(named.map(dept => [dept.children[0].type, dept.children[0].props.name, dept.children[1]]),
    [[DepartmentMark, 'Finance', 'Finance'], [DepartmentMark, 'Legal', 'Legal'], [DepartmentMark, 'Sales', 'Sales']])
  assert.deepEqual(lock.children.filter(child => typeof child === 'string'), [' and ', ' and '])
})
