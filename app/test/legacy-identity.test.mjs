// Modified for uomure: uomure's app name, an installer GUID of its own, and no reuse of an installed
// DeepSeek Bot's shell data.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { parse } from 'yaml'
import { APP_ID, configureIdentity, LEGACY_ARTIFACT_PREFIX, mockKeychainArgs } from '../src/legacy.mjs'

function fixture({ packaged = true, initialSwitches = [] } = {}) {
  const app = new EventEmitter()
  const appData = join(tmpdir(), 'dsbot-identity-fixture')
  const current = join(appData, 'DS Bot')
  const paths = { appData, userData: current }
  const names = []
  const switches = [...initialSwitches]
  Object.assign(app, {
    isPackaged: packaged,
    getPath: name => paths[name],
    setPath: (name, value) => { paths[name] = value },
    setName: name => names.push(name),
    setAppUserModelId: id => { app.id = id },
    commandLine: {
      appendSwitch: name => switches.push(name),
      hasSwitch: name => switches.includes(name),
    },
  })
  return { app, paths, names, switches, current }
}

for (const platform of ['win32', 'darwin', 'linux']) {
  test(`${platform}: an installed DeepSeek Bot's shell data is never reused`, () => {
    const f = fixture()
    let created
    assert.deepEqual(configureIdentity(f.app, { env: {}, platform, mkdir: path => { created = path } }), { userData: f.current })
    assert.equal(f.paths.sessionData, f.current)
    assert.equal(created, f.current)
    assert.deepEqual(f.names, [])
    if (platform === 'win32') assert.equal(f.app.id, APP_ID)
  })
}

test('an explicit shell directory never probes installed user data', () => {
  const f = fixture()
  const explicit = join(tmpdir(), 'dsbot-custom-shell')
  assert.equal(configureIdentity(f.app, { env: { DS_BOT_SHELL_DATA: explicit }, mkdir: () => {}, exists: () => { throw new Error('must not probe') } }).userData, explicit)
  assert.equal(f.paths.sessionData, explicit)
})

test('an isolated data run never probes an installed application', () => {
  const f = fixture({ packaged: false })
  assert.equal(configureIdentity(f.app, { env: { DS_BOT_HOME: '/tmp/dsbot-test-data' }, mkdir: () => {}, exists: () => { throw new Error('must not probe') } }).userData, f.current)
})


test('macOS uses the mock keychain only for unpackaged runs with isolated shell data', () => {
  assert.deepEqual(mockKeychainArgs('darwin'), ['--use-mock-keychain'])
  assert.deepEqual(mockKeychainArgs('win32'), [])
  assert.deepEqual(mockKeychainArgs('linux'), [])

  const isolatedSource = fixture({ packaged: false })
  configureIdentity(isolatedSource.app, { env: { DS_BOT_SHELL_DATA: '/tmp/dsbot-dev-shell' }, platform: 'darwin', mkdir: () => {}, exists: () => false })
  assert.deepEqual(isolatedSource.switches, ['use-mock-keychain'])

  const isolatedBoth = fixture({ packaged: false })
  configureIdentity(isolatedBoth.app, { env: { DS_BOT_HOME: '/tmp/dsbot-dev-home', DS_BOT_SHELL_DATA: '/tmp/dsbot-dev-shell' }, platform: 'darwin', mkdir: () => {}, exists: () => false })
  assert.deepEqual(isolatedBoth.switches, ['use-mock-keychain'])

  const preset = fixture({ packaged: false, initialSwitches: ['use-mock-keychain'] })
  configureIdentity(preset.app, { env: { DS_BOT_SHELL_DATA: '/tmp/dsbot-dev-shell' }, platform: 'darwin', mkdir: () => {}, exists: () => false })
  assert.deepEqual(preset.switches, ['use-mock-keychain'])

  // Default shell directories must stay on the real login keychain
  // so existing cookies and ChatGPT sign-in credentials remain decryptable.
  const defaultSource = fixture({ packaged: false })
  configureIdentity(defaultSource.app, { env: {}, platform: 'darwin', mkdir: () => {}, exists: () => false })
  assert.deepEqual(defaultSource.switches, [])

  const homeOnlySource = fixture({ packaged: false })
  configureIdentity(homeOnlySource.app, { env: { DS_BOT_HOME: '/tmp/dsbot-test-data' }, platform: 'darwin', mkdir: () => {}, exists: () => false })
  assert.deepEqual(homeOnlySource.switches, [])

  // Packaged apps never silently downgrade encryption via environment variables.
  for (const env of [
    {},
    { DS_BOT_HOME: '/tmp/dsbot-home' },
    { DS_BOT_SHELL_DATA: '/tmp/dsbot-shell' },
    { DS_BOT_HOME: '/tmp/dsbot-home', DS_BOT_SHELL_DATA: '/tmp/dsbot-shell' },
  ]) {
    const packaged = fixture({ packaged: true })
    configureIdentity(packaged.app, { env, platform: 'darwin', mkdir: () => {}, exists: () => false })
    assert.deepEqual(packaged.switches, [], JSON.stringify(env))
  }

  for (const platform of ['win32', 'linux']) {
    const dev = fixture({ packaged: false })
    configureIdentity(dev.app, { env: { DS_BOT_HOME: '/tmp/dsbot-test-data', DS_BOT_SHELL_DATA: '/tmp/dsbot-dev-shell' }, platform, mkdir: () => {}, exists: () => false })
    assert.deepEqual(dev.switches, [], platform)
  }
})

for (const suffix of ['mac-arm64.zip', 'mac-x64.zip', 'linux-amd64.deb']) {
  test(`old update clients receive the identical DS Bot payload: ${suffix}`, () => {
    const root = mkdtempSync(join(tmpdir(), 'dsbot-release-alias-'))
    try {
      const source = join(root, `DS-Bot-1.2.3-${suffix}`)
      const payload = Buffer.from('new DS Bot package')
      writeFileSync(source, payload)
      const result = spawnSync(process.execPath, ['scripts/legacy-release-assets.mjs', source], { cwd: new URL('../', import.meta.url), encoding: 'utf8' })
      assert.equal(result.status, 0, result.stderr)
      const alias = join(root, `${LEGACY_ARTIFACT_PREFIX}-1.2.3-${suffix}`)
      assert.deepEqual(readFileSync(alias), payload)
      assert.equal(existsSync(source), true)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
}


// The installer GUID comes from uomure's own app id, so a uomure install never replaces upstream's.
test('the Windows installer GUID is derived from the app id, not inherited', () => {
  const config = parse(readFileSync(new URL('../electron-builder.yml', import.meta.url), 'utf8'))
  assert.equal(config.appId, APP_ID)
  assert.equal(config.nsis.guid, undefined)
})
