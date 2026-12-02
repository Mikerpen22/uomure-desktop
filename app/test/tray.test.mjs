// The system tray: the icon, its menu and the way it goes away.
// Modified for uomure: the mark follows the team's state, with a mark for every state on every platform.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { describe, test } from 'node:test'
import { existsSync } from 'node:fs'
import { createTray, TRAY_STATES, trayFilesOf } from '../src/tray.mjs'

function harness({ platform = 'win32' } = {}) {
  const trays = []
  const menus = []
  const Menu = { buildFromTemplate: template => template }
  const Tray = class extends EventEmitter {
    constructor(image) { super(); this.image = image; trays.push(this) }
    setToolTip(value) { this.tooltip = value }
    setContextMenu(menu) { this.menu = menu; menus.push(menu) }
    setImage(image) { this.image = image }
    destroy() { this.destroyed = true }
  }
  const calls = { open: 0, quit: 0 }
  const tray = createTray({
    Tray, Menu, platform, image: { empty: false }, tooltip: 'DS Bot',
    open: { label: 'Open', run: () => { calls.open += 1 } },
    quit: { label: 'Quit', run: () => { calls.quit += 1 } },
    log: { warn: () => {} },
  })
  return { tray, trays, menus, calls }
}

describe('the tray', () => {
  test('the icon carries the tooltip and a menu with Open and Quit', () => {
    const app = harness()
    assert.equal(app.trays.length, 1)
    assert.equal(app.trays[0].tooltip, 'DS Bot')
    assert.deepEqual(app.menus[0].map(item => item.label ?? 'separator'), ['Open', 'separator', 'Quit'])
  })

  test('a click opens the window, and the menu opens and quits it', () => {
    const app = harness()
    app.trays[0].emit('click')
    assert.equal(app.calls.open, 1)
    app.menus[0][0].click()
    assert.equal(app.calls.open, 2)
    app.menus[0].at(-1).click()
    assert.equal(app.calls.quit, 1)
  })

  test('on macOS the menu of the icon is the way back, not a click', () => {
    const app = harness({ platform: 'darwin' })
    assert.equal(app.trays[0].listenerCount('click'), 0, 'the icon has no click of its own')
    app.menus[0][0].click()
    assert.equal(app.calls.open, 1)
  })

  test('the mark changes with the team, and a gone icon takes no new mark', () => {
    const app = harness()
    app.tray.setImage({ state: 'working' })
    assert.deepEqual(app.trays[0].image, { state: 'working' })
    app.tray.dispose()
    app.tray.setImage({ state: 'waiting' })
    assert.deepEqual(app.trays[0].image, { state: 'working' })
  })

  test('every platform has a mark for every state of the team', () => {
    assert.deepEqual(trayFilesOf('darwin', 'idle'), { file: 'trayTemplate.png', retina: 'trayTemplate@2x.png' })
    assert.deepEqual(trayFilesOf('win32', 'waiting'), { file: 'tray-waiting.ico' })
    assert.deepEqual(trayFilesOf('linux', 'working'), { file: 'tray-working.png' })
    for (const platform of ['darwin', 'win32', 'linux']) {
      for (const state of TRAY_STATES) {
        for (const file of Object.values(trayFilesOf(platform, state))) assert.ok(existsSync(new URL(`../assets/${file}`, import.meta.url)), `${file} is in assets`)
      }
    }
  })

  test('the icon goes away once', () => {
    const app = harness()
    app.tray.dispose()
    app.tray.dispose()
    assert.equal(app.trays[0].destroyed, true)
  })

  test('identical setComputer updates do not rebuild the native menu', () => {
    const app = harness()
    assert.equal(app.menus.length, 1)
    app.tray.setComputer([])
    assert.equal(app.menus.length, 1, 'empty -> empty skips menu rebuild')
    app.tray.setComputer([{ label: 'River · Notes', botId: 'w1' }])
    assert.equal(app.menus.length, 2)
    app.tray.setComputer([{ label: 'River · Notes', botId: 'w1' }])
    assert.equal(app.menus.length, 2, 'identical entries skip menu rebuild')
    app.tray.setComputer([{ label: 'River · Safari', botId: 'w1' }])
    assert.equal(app.menus.length, 3, 'changed entries rebuild menu')
  })
})
