// Added for uomure: runs the sidecar's Python tests (test/uomure) with the Python the Host would use.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { findPython } from '../src/host/uomure/python.js'

const python = findPython()

test('the sidecar passes its Python tests', { skip: python === undefined && 'no Python 3.11 or newer' }, () => {
  const run = spawnSync(python, ['-B', '-m', 'unittest', 'discover', '-s', 'test/uomure'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    encoding: 'utf8',
    timeout: 120_000,
  })
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stderr, /\nOK\n?$/)
})
