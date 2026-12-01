// uomure publishes no releases yet: a packaged start with no explicit feed checks for nothing.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { app, state } from './helpers/fake-electron.mjs'
import { state as hostState } from './helpers/fake-host-process.mjs'
import { state as updaterState } from './helpers/fake-updater.mjs'
import { handOff, startApp, waitFor, window } from './helpers/app-harness.mjs'
import { installHooks } from './helpers/register.mjs'

await installHooks()

Object.defineProperty(process, 'platform', { value: 'win32' })
delete process.env.DS_BOT_UPDATE_URL

test('a packaged start without an update feed never checks for updates', async () => {
  try {
    await startApp()
    await waitFor(() => window() !== undefined, 'open the window')
    hostState.release()
    await handOff()
    await new Promise(resolve => { setTimeout(resolve, 50) })
    assert.equal(updaterState.checks, 0)
  } finally {
    app.quit()
    await waitFor(() => state.tray?.destroyed === true, 'take the tray away')
  }
})
