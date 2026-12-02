// Added for uomure: the chat column, the composer and the start window follow ds-bot's one spacing and corner scale.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const appCss = read('../ui/src/app.css')
const rule = (css, selector) => css.split('\n').find(line => line.startsWith(`${selector}{`))

test('the chat column and the composer sit one inset from both edges', () => {
  // The scroller's 5 px scrollbar gutter is part of its right inset.
  assert.match(rule(appCss, '.dsb-scroll'), /padding:64px calc\(var\(--bt-inset\) - 5px\) var\(--bt-inset\) var\(--bt-inset\)/u)
  assert.doesNotMatch(rule(appCss, '.dsb-scroll'), /margin-right/u)
  assert.match(rule(appCss, '.dsb-composer-root'), /padding:0 var\(--bt-inset\) var\(--bt-inset\)/u)
  // A composer that grows to several lines keeps its corner.
  assert.doesNotMatch(appCss, /\.dsb-composer\[data-multiline\]\{border-radius/u)
})

test('the start window mirrors the corners of the shared scale', () => {
  const scale = read('../../ds-bot/src/client/styles.js').split('\n').find(line => line.startsWith('body{--bt-space-1:'))
  const corner = name => scale.match(new RegExp(`--bt-radius-${name}:calc\\((\\d+px)\\*`, 'u'))[1]
  const mirror = read('../src/start/start.css').match(/:root\{--bt-radius-field:(\d+px);--bt-radius-card:(\d+px)\}/u)
  assert.deepEqual(mirror.slice(1), [corner('field'), corner('card')])
})
