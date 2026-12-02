// Added for uomure: the app runs the ds-bot of this checkout. npm installs ../ds-bot as a copy
// (install-links), and a copy left from before a ds-bot change runs old Host code with no
// error: a uomure room once filed its locks under an old key there, so the desktop window
// showed none, though ds-bot's own tests passed. `npm ci` makes the copy again.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('..', import.meta.url))
const source = join(app, '..', 'ds-bot')
const installed = join(app, 'node_modules', 'ds-bot')
// What the Host and the window run: the plugin, its Host modules and the built client.
const PARTS = ['index.js', 'plugin.js', 'client.js', 'src/host', 'src/shared']

const filesOf = (root, part) => {
  const path = join(root, part)
  if (!lstatSync(path).isDirectory()) return [part]
  return readdirSync(path, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name).slice(root.length + 1))
}
const digestOf = (root, file) => createHash('sha256').update(readFileSync(join(root, file))).digest('hex')

test('the installed ds-bot is this checkout\'s (run npm ci after changing ds-bot)', { skip: lstatSync(installed, { throwIfNoEntry: false })?.isSymbolicLink() !== false && 'ds-bot is linked or missing' }, () => {
  const stale = PARTS.flatMap(part => [...new Set([...filesOf(source, part), ...filesOf(installed, part)])])
    .filter((file) => {
      try { return digestOf(source, file) !== digestOf(installed, file) } catch { return true }
    })
  assert.deepEqual(stale, [])
})
