// Added for uomure: one spacing and corner scale, defined once and used by every main surface.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const client = new URL('../src/client/', import.meta.url)
const read = name => readFileSync(new URL(name, client), 'utf8')
const styles = read('styles.js')
// The declarations of the first rule whose line starts with this selector.
const rule = (source, selector) => {
  const line = source.split('\n').find(text => text.startsWith(`${selector}{`))
  assert.ok(line, `no rule for ${selector}`)
  return line.slice(selector.length + 1, line.lastIndexOf('}'))
}

test('the scale is defined once, on 8 with 4 for tight cases, and its corners nest', () => {
  const files = readdirSync(client, { recursive: true }).filter(name => name.endsWith('.js'))
  const defining = files.filter(name => /--bt-(?:space-\d|inset|radius-[a-z]+):/u.test(read(name)))
  assert.deepEqual(defining, ['styles.js'])
  assert.equal(styles.match(/--bt-space-1:/gu).length, 1)

  const scale = styles.split('\n').find(line => line.startsWith('body{--bt-space-1:'))
  const tokens = Object.fromEntries([...scale.matchAll(/(--bt-[a-z0-9-]+):([^;}]+)/gu)].map(([, name, value]) => [name, value]))
  assert.deepEqual(['1', '2', '3', '4', '5', '6'].map(step => tokens[`--bt-space-${step}`]), ['4px', '8px', '12px', '16px', '24px', '32px'])
  assert.equal(tokens['--bt-inset'], 'var(--bt-space-4)')
  // The px corners follow the appearance's corner factor, as scaleCss does for the px corners it rewrites.
  const corner = name => Number(tokens[`--bt-radius-${name}`].match(/^calc\((\d+)px\*var\(--bt-r,1\)\)$/u)?.[1])
  assert.deepEqual([corner('field'), corner('card'), corner('sheet')], [12, 16, 24])
  assert.equal(tokens['--bt-radius-pill'], '999px')
  // A menu's items sit 4 in from its edge and a settings page's nav items 12, so their corners are the outer less that.
  assert.equal(corner('card') - 4, corner('field'))
  assert.equal(corner('sheet') - 12, corner('field'))
})

test('the main surfaces take their corners and insets from the scale, never a px value of their own', () => {
  const surfaces = [
    [styles, '.bt-row', 'field'], [styles, '.bt-input', 'field'], [styles, '.bt-option', 'field'],
    [styles, '.bt-menu button', 'field'], [styles, '.bt-settings-item', 'field'], [styles, '.bt-set-search', 'field'],
    [styles, '.bt-tile', 'card'], [styles, '.bt-bubble', 'card'], [styles, '.bt-ububble', 'card'], [styles, '.bt-menu', 'card'],
    [styles, '.bt-drop', 'card'], [styles, '.bt-palette', 'card'], [styles, '.bt-set-card', 'card'], [styles, '.bt-ov-bot', 'card'],
    [styles, '.bt-settings', 'sheet'], [styles, '.bt-mem', 'sheet'], [styles, '.bt-rn-dialog', 'sheet'],
    [styles, '.bt-tag', 'pill'], [styles, '.bt-seg', 'pill'], [styles, '.bt-seg button', 'pill'],
    [read('member-status.js'), '.bt-mw-card', 'card'], [read('feedback.js'), '.bt-toast', 'card'],
    [read('inbox.js'), '.bt-ib-row', 'card'], [read('user-message.js'), '.bt-ubody', 'card'],
  ]
  for (const [source, selector, corner] of surfaces) {
    const declarations = rule(source.split('\n').map(line => line.trimStart()).join('\n'), selector)
    assert.match(declarations, new RegExp(`border-radius:var\\(--bt-radius-${corner}\\)`, 'u'), selector)
    assert.doesNotMatch(declarations, /border-radius:\d/u, selector)
  }
  assert.match(rule(styles, '.bt-menu'), /padding:var\(--bt-space-1\)/u)
  assert.match(rule(styles, '.bt-drawer-body'), /padding:var\(--bt-inset\)/u)
  assert.match(rule(styles, '.bt-leftcol'), /padding:var\(--bt-top-clearance,0px\) var\(--bt-inset\) var\(--bt-space-2\)/u)
})

test('sidebar rows sit one inset from both edges whether or not the scrollbar shows', () => {
  assert.match(rule(styles, '.bt-side'), /padding:0 0 var\(--bt-space-2\)/u)
  const list = rule(styles, '.bt-side:not(.bt-rail)>.bt-list')
  assert.match(list, /margin-inline:calc\(-1 \* var\(--bt-inset\)\)/u)
  assert.match(list, /scrollbar-gutter:stable both-edges/u)
  assert.match(rule(styles, '.bt-side:not(.bt-rail)>.bt-list::-webkit-scrollbar'), /^width:var\(--bt-inset\)$/u)
  assert.doesNotMatch(rule(styles, '.bt-side-top'), /margin-right/u)
})
