// Added for uomure: team mode. An app that joined a team starts no Host of its own: the start
// window shows the Join card, the token is posted once to the team's Gateway and never kept,
// and the team window opens on the team's address in a partition of its own, with only the
// bridges that draw the window.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { before, test } from 'node:test'
import { paths, session, state } from './helpers/fake-electron.mjs'
import { state as hosts } from './helpers/fake-host-process.mjs'
import { startApp, startState, startWindows, waitFor, window } from './helpers/app-harness.mjs'
import { installHooks } from './helpers/register.mjs'
import { joinWanted, originOf, partitionOf } from '../src/team-mode.mjs'

await installHooks()

const TEAM = 'https://team.example.ts.net'
// Made up here, so no real token is ever in the repository.
const token = `uom_${randomBytes(4).toString('hex')}_${randomBytes(32).toString('base64url')}`
const posts = []
const cookies = []
const permissions = {}

before(async () => {
  mkdirSync(paths.userData, { recursive: true })
  writeFileSync(join(paths.userData, 'team.json'), JSON.stringify({ origin: TEAM }))
  // The team's partition: a Gateway that takes the token and sets the session cookie.
  const fromPartition = session.fromPartition
  session.fromPartition = (name) => Object.assign(fromPartition(name), {
    name,
    fetch: async (url, init) => {
      posts.push({ url, init })
      cookies.push({ name: 'uom_s', domain: new URL(url).hostname })
      return { status: 200 }
    },
    cookies: { get: async () => cookies },
    webRequest: { onCompleted: () => {} },
    setPermissionRequestHandler: (handler) => { permissions.request = handler },
    setPermissionCheckHandler: (handler) => { permissions.check = handler },
    clearStorageData: async () => {},
  })
  await startApp()
})

test('a joined app opens on the Join card and starts no Host', async () => {
  await waitFor(() => startState()?.card?.kind === 'join', 'show the Join card')
  assert.equal(startState().card.url, TEAM)
  assert.equal(hosts.starts, 0, 'no Host')
  assert.equal(window(), undefined, 'no team window before the team is open')
})

test('the token goes to the Gateway once and is never kept; the team window opens on the team', async () => {
  const start = startWindows().at(-1)
  start.webContents.mainFrame.url = start.url
  await state.ipc.get('ds-bot:start-act')({ sender: start.webContents, senderFrame: start.webContents.mainFrame }, 'join', { url: 'team.example.ts.net', token })
  await waitFor(() => window() !== undefined, 'build the team window')
  assert.equal(posts.length, 1)
  assert.equal(posts[0].url, `${TEAM}/uomure/session`)
  assert.equal(posts[0].init.headers.origin, TEAM)
  assert.equal(JSON.parse(posts[0].init.body).token, token)
  const saved = readFileSync(join(paths.userData, 'team.json'), 'utf8')
  assert.deepEqual(JSON.parse(saved), { origin: TEAM })
  const prefs = window().options.webPreferences
  assert.equal(prefs.partition, partitionOf(TEAM))
  assert.ok(prefs.additionalArguments.includes(`--ds-bot-origin=${TEAM}`))
  assert.ok(prefs.additionalArguments.includes('--ds-bot-team=1'))
  assert.equal(prefs.webviewTag, false)
  await waitFor(() => window().loaded.includes(`${TEAM}/`), 'load the team')
  assert.equal(hosts.starts, 0, 'still no Host')
  // The team's page gets no device.
  assert.equal(permissions.check(null, 'media'), false)
  let granted
  permissions.request(null, 'media', (answer) => { granted = answer })
  assert.equal(granted, false)
})

test('team addresses: https, plain http only on this computer', () => {
  assert.equal(originOf('team.example.ts.net'), TEAM)
  assert.equal(originOf('127.0.0.1:17841'), 'http://127.0.0.1:17841')
  assert.equal(originOf('http://team.example.ts.net'), undefined)
  assert.equal(originOf('https://user:pass@team.example.ts.net'), undefined)
  assert.equal(joinWanted(['--join=signedOut'], paths.userData), 'signedOut')
  assert.equal(joinWanted([], paths.userData), '')
})
