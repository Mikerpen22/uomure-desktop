// Added for uomure: team mode on one shared Host. The people store, the audit log and the
// Gateway; which channels each person belongs to (`room.uomure.people`); who sent each
// message; and the admin endpoints the Host owner's window calls (`uomure-team*`,
// `uomure-person-*`, `uomure-token-*`, `uomure-session-revoke`, `uomure-org-set`). Admin
// endpoints answer only the owner's own window: a request through the Gateway or the phone
// is refused.
import { join } from 'node:path'
import { createAudit } from './audit.js'
import { createGateway } from './gateway/index.js'
import { allowedEndpoints } from './gateway/allowlist.js'
import { cleanContextBudget, cleanCurrency, cleanLanguage, cleanWholeLines, createPeople } from './people.js'

// Requests the Gateway named, and the person each came from, until the message arrives.
const REQUESTS_KEPT = 512
// The Gateway's port when the owner names none.
export const DEFAULT_PORT = 17841

const refused = message => Object.assign(new Error(message), { code: 'bot/refused' })
const invalid = message => Object.assign(new Error(message), { code: 'bot/invalid' })

export function createTeam(rt, { isOn, settingsOf, save, sight, uiDir = () => process.env.DS_BOT_UI_DIR || undefined, makeGateway = createGateway } = {}) {
  const dir = join(rt.home, 'uomure')
  const people = createPeople({ dir })
  const audit = createAudit({ dir })
  const requests = new Map()
  let address = null
  let gatewayError = null

  const on = () => people.team().on === true
  const memberIds = room => (settingsOf(room).people ?? []).map(entry => entry.personId)
  const roomsOfPerson = personId => Object.values(rt.state?.rooms ?? {}).filter(room => isOn(room) && memberIds(room).includes(personId))

  // The channels a person can reach, as allowlist.js and view.js ask for them. A Session id
  // names a channel only when it is the channel's own (current or earlier part), never a
  // member Bot's Session in it.
  function reach(person) {
    const rooms = new Set(roomsOfPerson(person.id).map(room => room.id))
    const own = (id) => {
      if (typeof id !== 'string' || id === '') return undefined
      const room = rt.roomOf(id) ?? (rt.pastOwners?.get(id)?.botId === undefined ? rt.roomOf(rt.pastOwners?.get(id)?.roomId) : undefined)
      return room !== undefined && rooms.has(room.id) ? room : undefined
    }
    const bots = new Set([...rooms].flatMap(id => rt.roomOf(id)?.members ?? []))
    return {
      rooms,
      departments: person.departments,
      roomOf: own,
      seesBot: id => bots.has(id),
      // A live reply in one of the person's channels: the channel's Session or a member's in it.
      roomOfSession: id => own(id) ?? (rooms.has(rt.groupOwners?.get(id)?.roomId) ? rt.roomOf(rt.groupOwners.get(id).roomId) : undefined),
    }
  }

  const gateway = makeGateway({
    people,
    audit,
    handle: (...args) => rt.botHandle(...args),
    shape: (...args) => sight.shape(...args),
    streams: (...args) => sight.streams(...args),
    subscribe: listener => rt.subscribeFeed(listener),
    reach,
    noteRequest: (requestId, personId) => {
      requests.set(requestId, personId)
      while (requests.size > REQUESTS_KEPT) requests.delete(requests.keys().next().value)
    },
    uiDir,
    warn: (...args) => rt.warn(...args),
  })

  // Whatever changed the team (a channel turned off or deleted, its people) may end someone's
  // reach: the Gateway asks each open stream again.
  rt.onSaved?.(() => gateway.recheck())

  async function reconcile() {
    const team = people.team()
    if (!team.on) {
      await gateway.stop()
      address = null
      return
    }
    try {
      address = await gateway.start({ port: team.port ?? DEFAULT_PORT, authority: team.authority })
      gatewayError = null
    } catch (error) {
      address = null
      gatewayError = error?.code === 'EADDRINUSE' ? `Port ${team.port ?? DEFAULT_PORT} is in use` : String(error?.message ?? error)
      rt.warn('uomure: the Gateway could not start: %s', gatewayError)
    }
  }

  // The person a message came from: the one the Gateway named for its request, else the
  // Host owner, whose own window (and phone) sends without the Gateway.
  const senderOf = (rpcId) => {
    if (!on()) return undefined
    const personId = typeof rpcId === 'string' ? requests.get(rpcId) : undefined
    return people.person(personId) ?? people.hostOwner()
  }

  const view = () => ({
    team: { ...people.team(), currency: people.currency(), language: people.language(), contextBudget: people.contextBudget(), wholeLines: people.wholeLines(), status: !on() ? 'off' : address !== null ? 'running' : 'error', ...(address ?? {}), ...(gatewayError && on() ? { error: gatewayError } : {}) },
    people: people.people(),
    tokens: people.tokens(),
    sessions: people.sessions(),
    channels: Object.values(rt.state?.rooms ?? {}).filter(isOn).map(room => ({ id: room.id, name: room.name, people: memberIds(room) })),
    allowed: allowedEndpoints(),
  })

  const asOwner = (meta) => {
    if (meta?.remote === true) throw refused('Only the Host owner can manage the team')
  }

  // `name` is the endpoint after `uomure-`; undefined when it is not a team endpoint.
  async function endpoint(name, body = {}, meta) {
    const owner = people.hostOwner()?.id ?? null
    switch (name) {
      case 'team':
        asOwner(meta)
        return view()
      case 'team-set': {
        asOwner(meta)
        const port = body.port === undefined ? undefined : Number(body.port)
        if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) throw invalid('port must be a port number')
        const authority = body.authority === undefined ? undefined : String(body.authority).trim()
        if (authority !== undefined && authority !== '' && !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(authority)) throw invalid('The address is a host name, with a port if it has one')
        // The Host's company settings, each checked here and audited when it changes: a
        // research run sets them without code changes and reads them back from the trail.
        const company = Object.fromEntries(Object.entries({ currency: cleanCurrency, language: cleanLanguage, contextBudget: cleanContextBudget, wholeLines: cleanWholeLines })
          .filter(([key]) => body[key] !== undefined)
          .map(([key, clean]) => [key, clean(body[key])]))
        const settings = { ...(port === undefined ? {} : { port }), ...(authority === undefined ? {} : { authority }), ...company }
        if (body.on === true) {
          people.turnOn({ ...settings, owner: body.owner ?? {} })
          audit.record({ actor: people.hostOwner().id, action: 'team-on', target: null, detail: settings })
        } else if (body.on === false) {
          people.turnOff()
          audit.record({ actor: owner, action: 'team-off', target: null })
        } else {
          people.setTeam(settings)
          for (const [key, value] of Object.entries(company)) audit.record({ actor: owner, action: `${key}-set`, target: null, detail: { [key]: value } })
        }
        await reconcile()
        return view()
      }
      case 'person-add': {
        asOwner(meta)
        const person = people.addPerson(body)
        audit.record({ actor: owner, action: 'person-add', target: person.id, detail: { name: person.name, departments: person.departments, limit: person.limit, admin: person.admin, reportsTo: person.reportsTo ?? null } })
        return view()
      }
      case 'person-edit': {
        asOwner(meta)
        const person = people.editPerson(String(body.id ?? ''), body)
        audit.record({ actor: owner, action: 'person-edit', target: person.id, detail: { name: person.name, departments: person.departments, limit: person.limit, admin: person.admin, reportsTo: person.reportsTo ?? null, disabled: person.disabled === true } })
        if (person.disabled) gateway.closePerson(person.id)
        return view()
      }
      // The org approvals walk: a company kit's `departments`, `people` and `org.people`.
      case 'org-set': {
        asOwner(meta)
        const counts = people.setOrg(body.org ?? body)
        audit.record({ actor: owner, action: 'org-set', target: null, detail: counts })
        return { ...view(), org: counts }
      }
      case 'token-mint': {
        asOwner(meta)
        const { token, meta: minted } = await people.mintToken(String(body.personId ?? ''))
        audit.record({ actor: owner, action: 'token-mint', target: `token:${minted.id}`, detail: { person: minted.personId } })
        // The only time the token is shown.
        return { ...view(), minted: { token, ...minted } }
      }
      case 'token-revoke': {
        asOwner(meta)
        const { personId, sessions } = people.revokeToken(String(body.id ?? ''))
        gateway.closeSessions(sessions)
        audit.record({ actor: owner, action: 'token-revoke', target: `token:${String(body.id)}`, detail: { person: personId, sessions: sessions.length } })
        return view()
      }
      case 'session-revoke': {
        asOwner(meta)
        const personId = people.revokeSession(String(body.id ?? ''))
        gateway.closeSessions([String(body.id ?? '')])
        audit.record({ actor: owner, action: 'session-revoke', target: `session:${String(body.id)}`, detail: { person: personId ?? null } })
        return view()
      }
      case 'person-channels': {
        asOwner(meta)
        const person = people.person(String(body.personId ?? ''))
        if (person === undefined) throw invalid('No such person')
        if (!Array.isArray(body.roomIds)) throw invalid('roomIds must be a list of channels')
        const wanted = new Set(body.roomIds.map(String))
        let changed = false
        for (const room of Object.values(rt.state?.rooms ?? {}).filter(isOn)) {
          const listed = settingsOf(room).people ?? []
          const has = listed.some(entry => entry.personId === person.id)
          if (has === wanted.has(room.id)) continue
          changed = true
          await save(room, { people: has ? listed.filter(entry => entry.personId !== person.id) : [...listed, { personId: person.id }] })
          audit.record({ actor: owner, action: has ? 'channel-leave' : 'channel-join', target: person.id, detail: { channel: room.id } })
        }
        // Open feeds were filtered for the old channels; the window opens them again.
        if (changed) gateway.closePerson(person.id)
        return view()
      }
      default:
        return undefined
    }
  }

  return {
    on,
    people,
    audit,
    reconcile,
    senderOf,
    endpoint,
    reach,
    stop: () => gateway.stop(),
    gateway: () => address,
  }
}
