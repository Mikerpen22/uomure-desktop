// Added for uomure: the people of a team that shares one Host. A person has departments and
// a commit limit; they sign in from their own app with a personal token, which becomes a
// session cookie at the uomure Gateway. Tokens are opaque handles (`uom_<id>_<secret>`),
// shown once and kept only as scrypt hashes; a session's secret is kept as a sha256 hash,
// since it is 32 random bytes and never typed. Everything is in `people.json`, written
// whole and atomically, readable only by the Host's user.
// M4c: people.json also holds the org: its departments, each with a lead, and its people,
// each with a title, departments, a limit and who they report to. The org may name people
// who are not on the team (they never sign in); approvals walk it (route.js). A team person
// reports to someone too. The Host's company currency and language, and how a member's
// context is built, are team settings, on or off.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { DEFAULT_LANGUAGE, LANGUAGES } from './bot-text.js'

const FILE = 'people.json'
const scryptAsync = promisify(scrypt)
const SCRYPT = { N: 16384, r: 8, p: 1 }
export const SESSION_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000
// A session's lastSeenAt is saved at most this often: every request slides it in memory.
const SEEN_SAVE_MS = 60_000
export const NAME_MAX = 40
const TITLE_MAX = 60
const DEPARTMENT_MAX = 24
const DEPARTMENTS_MAX = 12
const DEVICE_MAX = 80
// Sessions one token keeps; signing in again ends the oldest.
const SESSIONS_PER_TOKEN = 5
const TOKEN = /^uom_([0-9a-f]{8})_([A-Za-z0-9_-]{43})$/
const SESSION = /^([0-9a-f]{16})\.([A-Za-z0-9_-]{43})$/
// A person's id in the org; a team person's starts with p_ (its own, or the org's).
const ORG_ID = /^[A-Za-z0-9_-]{1,40}$/
const TEAM_ID = /^p_[A-Za-z0-9_-]{1,38}$/
const ORG_PEOPLE_MAX = 5000
const ORG_DEPARTMENTS_MAX = 500
const DEPARTMENT_NAME_MAX = 60
export const DEFAULT_CURRENCY = 'JPY'
// The protocol's context budget per member turn, in tokens (context.js). 220 was the
// 10,000-agent benchmark's figure; a room of tens of members affords more.
export const DEFAULT_CONTEXT_BUDGET = 1000
const CONTEXT_BUDGET_MIN = 100
const CONTEXT_BUDGET_MAX = 8000
const EMPTY_ORG = Object.freeze({ departments: [], people: [] })

const invalid = message => Object.assign(new Error(message), { code: 'bot/invalid' })
const missing = message => Object.assign(new Error(message), { code: 'bot/not-found' })
const sha256 = text => createHash('sha256').update(text).digest('hex')
const sameHex = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
const hashSecret = async (secret, salt) => (await scryptAsync(secret, salt, 32, SCRYPT)).toString('hex')

const cleanName = (value) => {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (name === '' || name.length > NAME_MAX || /[:：@#\n]/.test(name)) throw invalid(`A name is 1 to ${NAME_MAX} characters, without : @ or #`)
  return name
}
const cleanDepartments = (value) => {
  if (!Array.isArray(value) || value.length > DEPARTMENTS_MAX) throw invalid(`departments must be a list of up to ${DEPARTMENTS_MAX} names`)
  const list = [...new Set(value.map(item => String(item ?? '').trim()))]
  if (list.some(item => item === '' || item.length > DEPARTMENT_MAX || item === 'org')) throw invalid(`A department is 1 to ${DEPARTMENT_MAX} characters`)
  return list
}
// F1 holds a stamp whose sender has no limit, so every person has a finite one.
const cleanLimit = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw invalid('limit must be a number of 0 or more')
  return value
}
const cleanTitle = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX)
const cleanOrgId = (value, what) => {
  if (typeof value !== 'string' || !ORG_ID.test(value)) throw invalid(`${what} must be an id of letters, digits, _ or -`)
  return value
}
const cleanReportsTo = value => (value === null || value === undefined || value === '' ? null : cleanOrgId(value, 'reportsTo'))
// ISO 4217, as Intl formats it.
export const cleanCurrency = (value) => {
  const code = String(value ?? '').trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(code) || !Intl.supportedValuesOf('currency').includes(code)) throw invalid('currency must be a currency code such as JPY')
  return code
}
// The company language a Bot reads uomure's words in (bot-text.js).
export const cleanLanguage = (value) => {
  if (!LANGUAGES.includes(value)) throw invalid(`language must be one of ${LANGUAGES.join(', ')}`)
  return value
}
export const cleanContextBudget = (value) => {
  if (!Number.isInteger(value) || value < CONTEXT_BUDGET_MIN || value > CONTEXT_BUDGET_MAX) throw invalid(`contextBudget must be a whole number from ${CONTEXT_BUDGET_MIN} to ${CONTEXT_BUDGET_MAX}`)
  return value
}
export const cleanWholeLines = (value) => {
  if (typeof value !== 'boolean') throw invalid('wholeLines must be true or false')
  return value
}
const uniqueIds = (list, what) => {
  const ids = new Set(list.map(item => item.id))
  if (ids.size !== list.length) throw invalid(`Each ${what} id must be unique`)
  return list
}

// The org from a company kit or an earlier save: `departments` with their leads and `people`,
// and in a kit the whole org in `org.people`. Nothing else in it is read.
export function cleanOrg(input) {
  const raw = input !== null && typeof input === 'object' ? input : {}
  const departments = Array.isArray(raw.departments) ? raw.departments : []
  const listed = [...(Array.isArray(raw.org?.people) ? raw.org.people : []), ...(Array.isArray(raw.people) ? raw.people : [])]
  if (departments.length > ORG_DEPARTMENTS_MAX) throw invalid(`An org has up to ${ORG_DEPARTMENTS_MAX} departments`)
  // A kit lists the people on the team twice, in `people` and in `org.people`: the later one counts.
  const byId = new Map(listed.map(person => [person?.id, person]))
  if (byId.size > ORG_PEOPLE_MAX) throw invalid(`An org has up to ${ORG_PEOPLE_MAX} people`)
  const people = [...byId.values()].map(person => ({
    id: cleanOrgId(person?.id, 'A person'),
    name: cleanName(person.name),
    title: cleanTitle(person.title),
    departments: cleanDepartments(person.departments ?? []),
    limit: cleanLimit(person.limit ?? 0),
    reportsTo: cleanReportsTo(person.reportsTo),
  }))
  return {
    departments: uniqueIds(departments.map(department => ({
      id: cleanDepartments([department?.id])[0],
      name: String(department.name ?? department.id).replace(/\s+/g, ' ').trim().slice(0, DEPARTMENT_NAME_MAX),
      lead: cleanReportsTo(department.lead),
    })), 'department'),
    people,
  }
}

// What anyone but the store may see of a person, a token or a session: never a hash.
const personView = ({ id, name, title, departments, limit, admin, reportsTo, hostOwner, disabled }) => ({
  id, name, title, departments, limit, admin, ...(reportsTo ? { reportsTo } : {}), ...(hostOwner ? { hostOwner: true } : {}), ...(disabled ? { disabled: true } : {}),
})
const tokenView = ({ id, personId, createdAt, lastUsedAt, revokedAt }) => ({ id, personId, createdAt, lastUsedAt: lastUsedAt ?? null, ...(revokedAt ? { revokedAt } : {}) })
const sessionView = ({ id, personId, tokenId, device, lastSeenAt, expiresAt }) => ({ id, personId, tokenId, device, lastSeenAt, expiresAt })

export function createPeople({ dir, now = Date.now }) {
  const path = join(dir, FILE)
  let data = read()
  let seenSaved = 0

  function read() {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      return { team: parsed.team ?? { on: false }, people: parsed.people ?? [], tokens: parsed.tokens ?? [], sessions: parsed.sessions ?? [], org: parsed.org === undefined ? EMPTY_ORG : cleanOrg(parsed.org) }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      return { team: { on: false }, people: [], tokens: [], sessions: [], org: EMPTY_ORG }
    }
  }

  function write(next) {
    mkdirSync(dir, { recursive: true })
    const temp = `${path}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`
    writeFileSync(temp, `${JSON.stringify({ version: 1, ...next }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    try { chmodSync(temp, 0o600) } catch { /* Windows has no modes */ }
    renameSync(temp, path)
    data = next
    seenSaved = now()
  }

  const personOf = id => data.people.find(person => person.id === id)
  const active = person => person !== undefined && person.disabled !== true
  const live = session => session.expiresAt > now() && session.revokedAt === undefined

  function setTeam(team) {
    write({ ...data, team: { ...data.team, ...team } })
    return data.team
  }

  // Turning team mode on makes the person at this computer the first admin, once.
  function turnOn({ owner, ...team }) {
    const hostOwner = data.people.find(person => person.hostOwner)
    if (hostOwner === undefined) {
      const first = { ...newPerson({ ...owner, admin: true }), hostOwner: true }
      write({ ...data, people: [...data.people, first] })
    }
    return setTeam({ ...team, on: true })
  }

  // A person may join under their id in the org, so approvals routed to it reach them.
  function newPerson(input) {
    if (input.id !== undefined && (typeof input.id !== 'string' || !TEAM_ID.test(input.id) || input.id === 'p_unknown')) throw invalid('id must be p_ followed by letters, digits, _ or -')
    if (input.id !== undefined && personOf(input.id) !== undefined) throw invalid(`${input.id} is already on the team`)
    const reportsTo = cleanReportsTo(input.reportsTo)
    return {
      id: input.id ?? `p_${randomBytes(5).toString('hex')}`,
      name: cleanName(input.name),
      title: cleanTitle(input.title),
      departments: cleanDepartments(input.departments ?? []),
      limit: cleanLimit(input.limit),
      admin: input.admin === true,
      ...(reportsTo === null ? {} : { reportsTo }),
    }
  }

  const nameTaken = (name, except) => data.people.some(person => person.id !== except && person.name.toLowerCase() === name.toLowerCase())

  function addPerson(input) {
    const person = newPerson(input)
    if (nameTaken(person.name)) throw invalid(`${person.name} is already on the team`)
    write({ ...data, people: [...data.people, person] })
    return personView(person)
  }

  function editPerson(id, patch) {
    const person = personOf(id)
    if (person === undefined) throw missing('No such person')
    const next = {
      ...person,
      ...(patch.name === undefined ? {} : { name: cleanName(patch.name) }),
      ...(patch.title === undefined ? {} : { title: cleanTitle(patch.title) }),
      ...(patch.reportsTo === undefined ? {} : { reportsTo: cleanReportsTo(patch.reportsTo) ?? undefined }),
      ...(patch.departments === undefined ? {} : { departments: cleanDepartments(patch.departments) }),
      ...(patch.limit === undefined ? {} : { limit: cleanLimit(patch.limit) }),
      ...(patch.admin === undefined ? {} : { admin: patch.admin === true }),
    }
    if (nameTaken(next.name, id)) throw invalid(`${next.name} is already on the team`)
    // The Host owner stays an admin and can never be shut out of their own Host.
    if (person.hostOwner && (next.admin !== true || patch.disabled === true)) throw invalid('The Host owner stays an admin')
    const disabled = patch.disabled === undefined ? person.disabled === true : patch.disabled === true
    if (next.reportsTo === id) throw invalid('A person cannot report to themselves')
    const { disabled: _, ...rest } = next
    // Turning a person off ends their sessions: turning them on again opens none of them.
    write({
      ...data,
      people: data.people.map(item => (item.id === id ? { ...rest, ...(disabled ? { disabled: true } : {}) } : item)),
      sessions: disabled ? data.sessions.filter(session => session.personId !== id) : data.sessions,
    })
    return personView(personOf(id))
  }

  async function mintToken(personId) {
    if (!active(personOf(personId))) throw missing('No such person')
    let id = randomBytes(4).toString('hex')
    while (data.tokens.some(token => token.id === id)) id = randomBytes(4).toString('hex')
    const secret = randomBytes(32).toString('base64url')
    const salt = randomBytes(16).toString('hex')
    const token = { id, personId, salt, hash: await hashSecret(secret, salt), createdAt: now() }
    write({ ...data, tokens: [...data.tokens, token] })
    return { token: `uom_${id}_${secret}`, meta: tokenView(token) }
  }

  // Revoking a token ends every session it opened. Returns the ended sessions' ids.
  function revokeToken(id) {
    const token = data.tokens.find(item => item.id === id)
    if (token === undefined) throw missing('No such token')
    const at = now()
    const ended = data.sessions.filter(session => session.tokenId === id && live(session)).map(session => session.id)
    write({
      ...data,
      tokens: data.tokens.map(item => (item.id === id ? { ...item, revokedAt: item.revokedAt ?? at } : item)),
      sessions: data.sessions.filter(session => session.tokenId !== id),
    })
    return { personId: token.personId, sessions: ended }
  }

  function revokeSession(id) {
    const session = data.sessions.find(item => item.id === id)
    if (session === undefined) return undefined
    write({ ...data, sessions: data.sessions.filter(item => item.id !== id) })
    return session.personId
  }

  // The token's id even when its secret is wrong, so failures can be counted per token.
  const tokenIdOf = value => TOKEN.exec(typeof value === 'string' ? value : '')?.[1]

  // A token becomes a session: { cookie, person, session } or { error }.
  async function signIn(value, device) {
    const match = TOKEN.exec(typeof value === 'string' ? value : '')
    if (match === null) return { error: 'malformed' }
    const token = data.tokens.find(item => item.id === match[1])
    // Hash anyway, so a wrong id costs as long as a wrong secret.
    const hash = await hashSecret(match[2], token?.salt ?? '00')
    if (token === undefined || !sameHex(hash, token.hash)) return { error: 'wrong' }
    if (token.revokedAt !== undefined) return { error: 'revoked' }
    const person = personOf(token.personId)
    if (!active(person)) return { error: 'disabled' }
    const at = now()
    const secret = randomBytes(32).toString('base64url')
    const session = {
      id: randomBytes(8).toString('hex'),
      personId: person.id,
      tokenId: token.id,
      hash: sha256(secret),
      device: String(device ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, DEVICE_MAX) || 'Unknown device',
      lastSeenAt: at,
      expiresAt: at + SESSION_DAYS * DAY_MS,
    }
    const ended = data.sessions.filter(item => item.tokenId === token.id && live(item))
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt).slice(SESSIONS_PER_TOKEN - 1).map(item => item.id)
    write({
      ...data,
      tokens: data.tokens.map(item => (item.id === token.id ? { ...item, lastUsedAt: at } : item)),
      sessions: [...data.sessions.filter(item => live(item) && !ended.includes(item.id)), session],
    })
    return { cookie: `${session.id}.${secret}`, person: personView(person), session: sessionView(session), ended }
  }

  // The person behind a session cookie, sliding the session's expiry; undefined when the
  // cookie, its session, its token or its person is no longer good.
  function sessionOf(cookie) {
    const match = SESSION.exec(typeof cookie === 'string' ? cookie : '')
    if (match === null) return undefined
    const session = data.sessions.find(item => item.id === match[1])
    if (session === undefined || !live(session) || !sameHex(sha256(match[2]), session.hash)) return undefined
    const token = data.tokens.find(item => item.id === session.tokenId)
    const person = personOf(session.personId)
    if (token === undefined || token.revokedAt !== undefined || !active(person)) return undefined
    const at = now()
    const slid = { ...session, lastSeenAt: at, expiresAt: at + SESSION_DAYS * DAY_MS }
    const sessions = data.sessions.map(item => (item.id === session.id ? slid : item))
    if (at - seenSaved >= SEEN_SAVE_MS) write({ ...data, sessions })
    else data = { ...data, sessions }
    return { person: personView(person), session: sessionView(slid) }
  }

  function setOrg(input) {
    const org = cleanOrg(input)
    write({ ...data, org })
    return { departments: org.departments.length, people: org.people.length }
  }

  // The org as approvals read it: the org's people, with each team person in place of their
  // own entry (their limit and departments are what F1 checks), and whether each is on the
  // team. Worked out again only when the store changed.
  let walked = { of: undefined, directory: undefined }
  function directory() {
    if (walked.of === data) return walked.directory
    const team = new Map(data.people.map(person => [person.id, person]))
    const fromOrg = data.org.people.map(person => (team.has(person.id) ? { ...person, ...onTeam(team.get(person.id), person) } : { ...person, onTeam: false }))
    const added = data.people.filter(person => !data.org.people.some(item => item.id === person.id)).map(person => onTeam(person, {}))
    const built = {
      departments: new Map(data.org.departments.map(({ id, name, lead }) => [id, { name, lead }])),
      people: new Map([...fromOrg, ...added].map(person => [person.id, person])),
    }
    walked = { of: data, directory: built }
    return built
  }
  const onTeam = (person, entry) => ({
    id: person.id, name: person.name, title: person.title || entry.title || '', departments: person.departments, limit: person.limit,
    reportsTo: person.reportsTo ?? entry.reportsTo ?? null, onTeam: active(person),
  })

  return {
    team: () => data.team,
    setTeam,
    currency: () => data.team.currency ?? DEFAULT_CURRENCY,
    language: () => data.team.language ?? DEFAULT_LANGUAGE,
    contextBudget: () => data.team.contextBudget ?? DEFAULT_CONTEXT_BUDGET,
    wholeLines: () => data.team.wholeLines ?? true,
    org: () => data.org,
    setOrg,
    directory,
    turnOn,
    turnOff: () => setTeam({ on: false }),
    people: () => data.people.map(personView),
    person: id => (personOf(id) === undefined ? undefined : personView(personOf(id))),
    activePeople: () => data.people.filter(active).map(personView),
    hostOwner: () => { const owner = data.people.find(person => person.hostOwner); return owner === undefined ? undefined : personView(owner) },
    tokens: () => data.tokens.map(tokenView),
    sessions: () => data.sessions.filter(live).map(sessionView),
    addPerson,
    editPerson,
    mintToken,
    revokeToken,
    revokeSession,
    tokenIdOf,
    signIn,
    sessionOf,
  }
}
