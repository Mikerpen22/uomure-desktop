// Modified for uomure: every Bot's character is drawn as a creature of uomure's 2D ink + wash
// cast (cast.js), whose eyes follow the mark's state; only photos keep the live layer. A group
// avatar is two overlapping creatures in its square, or a short row of up to three and a count,
// not a 2×2 grid; below the cast's 16 px floor it is its lead creature alone. A department is
// drawn as its creature (DepartmentMark), and Chief speaks for the team in a state (ChiefMark).
import { createElement as h, useEffect, useRef, useState } from 'react'
import { fnv1a, lookOf, shapeId, shapeOf } from './characters.js'
import { LiveMark } from './avatar/live.js'
import { CAST_FLOOR, CHIEF_CREATURE, castMarkup, creatureOf, departmentCreature, variantOf, watchDoze } from './cast.js'
import { MARK_STATES as STATES, avatarBadge, botState, isBrowserHandoff, isComputerHandoff, toolState } from './mark-states.js'
import { memo } from './memo.js'
import { currentPart, turnOutlineOf } from './text.js'
import { t } from './i18n.js'

export { colorOf, lookOf } from './characters.js'

// -------------------------------------------------------------------------
// Bot mark: the Bot's character (or its uploaded photo), looked up by lookOf.
//
// The flat art (characters.js) paints first and stays for marks at rest. A mark that
// moves gets a live layer (avatar/live.js): the character's 3D model turned and drawn
// by the avatar engine, from the same pose, so nothing jumps when it takes over.

// Mark states (mark-states.js, shared with the phone app): what the Bot is doing picks
// the motion.
export { avatarBadge, botState, isBrowserHandoff, isComputerHandoff, toolState }
// The newest turn a part's live outline lists, or undefined while the list holds none.
export const latestTurnOf = (list, part) => {
  const outline = turnOutlineOf(list, part)
  return Array.isArray(outline) && outline.length > 0 ? outline.at(-1).turn : undefined
}
// Whether the Bot's last turn in its chat failed. The host keeps the failure under the
// part and turn it happened in until a turn there goes through, but the roster that
// carries it is polled, while the part's turn outline is live. So a non-blocking failure
// counts until a later turn shows in the outline: a retry under way, finished or stopped
// leaves it behind at once, as the chat's failure card does (turn-error.js). A turn the
// host could not number (picked up after a restart) cannot be placed, so it counts. A
// block (a key, a balance) stands for the whole Bot until the host clears it on a
// completed turn or provider fix: turnOutline records turn/start, so a retry that is
// manually stopped must not hide an active block.
export function lastTurnFailed(bot, latestTurn) {
  if (bot === undefined) return false
  if (bot.blocked !== undefined) return true
  const failure = bot.failures?.[currentPart(bot)]
  if (failure === undefined) return false
  return !(failure.turn >= 1 && latestTurn > failure.turn)
}

const useFalse = () => false
const hasPendingRequest = list => Array.isArray(list) && list.some(entry => entry?.status === 'pending')

// Pending user-action cards stored on the roster for one Bot's DM:
// skill / AGENTS.md learning proposals, secret / connector / mail approvals,
// and ask_user / show_view cards.
export function botPendingOf(roster, bot) {
  if (bot === undefined) return { learning: false, cardApproval: false, question: false }
  const id = bot.id
  const part = currentPart(bot)
  const learning = (roster?.learning?.[id]?.length ?? 0) > 0
  const cardApproval = hasPendingRequest(roster?.secretRequests?.[id])
    || hasPendingRequest(roster?.connectorRequests?.[id])
    || hasPendingRequest(roster?.mailRequests?.[id])
  const question = roster?.questions?.[part] !== undefined || roster?.views?.[part] !== undefined
  return { learning, cardApproval, question }
}

// Direct-chat foreground and background approvals for one Bot (excluding group approvals #1623).
export function useBotApprovals(botId, useWork, useComputer) {
  const useReadWork = useWork ?? useFalse
  const useReadComputer = useComputer ?? useFalse
  const fgTool = useReadWork(work => botId !== undefined && (work.approvals ?? []).some(entry => entry.roomId === undefined && entry.botId === botId && entry.taskId === undefined && entry.answerable !== false))
  const fgComputer = useReadComputer(comp => botId !== undefined && Object.values(comp?.asks ?? {}).some(ask => ask.roomId === undefined && ask.botId === botId))
  const bgApproval = useReadWork(work => botId !== undefined && (work.approvals ?? []).some(entry => entry.roomId === undefined && entry.botId === botId && entry.taskId !== undefined && entry.answerable !== false))
  return { fgApproval: fgTool || fgComputer, bgApproval }
}

// Active browser/computer handoff hold waiting for the user on one Bot.
export function useBotHandoff(botId, useBrowserHolds, useComputer) {
  const useReadBrowserHolds = useBrowserHolds ?? useFalse
  const useReadComputer = useComputer ?? useFalse
  const browserHandoff = useReadBrowserHolds(map => botId !== undefined && isBrowserHandoff(map?.[botId]))
  const computerHandoff = useReadComputer(comp => botId !== undefined && isComputerHandoff(comp?.holds?.[botId]))
  return browserHandoff || computerHandoff
}

// Unified direct-chat mark state shared by the sidebar row, header pill and details drawer.
// Blocking DM approvals/questions/handoffs override a running foreground turn; non-blocking items
// (background-task approvals, learning proposals) alert once idle without hiding foreground work.
export function dmMarkState({ running = false, doing, failed = false, background = false, waitingApproval = false, replied = false, fgApproval = false, bgApproval = false, handoff = false, pending = {} }) {
  const blockingAlert = Boolean(fgApproval || pending.cardApproval || pending.question || handoff)
  const alert = blockingAlert || Boolean(bgApproval || pending.learning || waitingApproval)
  const dmDoing = blockingAlert ? 'alert' : doing === 'alert' ? undefined : doing
  return botState(running, dmDoing, alert, { failed, background, replied })
}

// Where petting happens: a sidebar avatar or the About mark with a ring around it
// (`.bt-pet-zone`), or a mark that can be poked.
const PET_ZONE = ':is(.bt-row,.bt-tile)>:is(.bt-mark,.bt-cluster),.bt-pet-zone'

// The live layer: made once the mark has something to show (a state, life at rest, the
// pointer), kept until the mark goes, so it plays its way back to rest instead of
// jumping there when the state ends. Marks that follow the pointer share one listener
// in the live clock (avatar/live.js).
// `still`: a mark drawn in 2D only (uomure's cast), which never gets a live layer.
function useLive(ref, { look, image, size, state, live, gaze, pokeable, seed, still }) {
  const awake = useRef(false)
  if (live || gaze || pokeable || state !== 'idle') awake.current = true
  const shape = image ? `image:${image}` : look.shape
  useEffect(() => {
    const node = ref.current
    if (still || !awake.current || !node) return undefined
    const def = image ? undefined : shapeOf(look.shape)
    const mark = new LiveMark(node, { look: { shape: image ? 'image' : shapeId(look.shape), color: look.color }, def, size, seed, live, state, canvas: !image, follow: gaze })
    const zone = live || pokeable ? node.parentElement?.closest(PET_ZONE) ?? (node.matches(PET_ZONE) ? node : pokeable ? node : null) : null
    const enter = (event) => {
      const box = node.getBoundingClientRect()
      mark.act(engine => engine.pet(true, event.clientX < box.left + box.width / 2 ? -1 : 1))
    }
    const leave = () => mark.act(engine => engine.pet(false))
    zone?.addEventListener('pointerenter', enter)
    zone?.addEventListener('pointerleave', leave)
    return () => {
      zone?.removeEventListener('pointerenter', enter)
      zone?.removeEventListener('pointerleave', leave)
      mark.destroy()
    }
  }, [awake.current, shape])
  useEffect(() => { ref.current?.__btLive?.update({ look: image ? undefined : { shape: shapeId(look.shape), color: look.color }, def: image ? undefined : shapeOf(look.shape), size, live, state, follow: gaze }) }, [look.color, size, live, state, gaze])
}

const sameLook = (a, b) => a === b || (a?.shape === b?.shape && a?.color === b?.color && a?.image === b?.image)
const sameBotLook = (a, b) => a === b || (
  a?.id === b?.id
  && a?.color === b?.color
  && a?.avatar?.shape === b?.avatar?.shape
  && a?.avatar?.color === b?.avatar?.color
  && a?.avatar?.image === b?.avatar?.image
  && a?.role === b?.role
  && a?.name === b?.name
)

// A mark moves for its state. `live` marks (sidebar, header, details) also come alive at
// rest and answer the pointer; transcript marks move only for a state, so a long chat
// stays still. `gaze` follows the pointer; `pokeable` answers a click.
export const BotMark = memo(function BotMark({ bot, look: given, size = 36, state = 'idle', live = false, gaze = false, pokeable = false, label }) {
  const look = given ?? lookOf(bot)
  const ref = useRef(null)
  // A photo that does not load shows the character instead; a new photo is tried again.
  const [broken, setBroken] = useState('')
  const image = look.image && look.image !== broken ? look.image : undefined
  const markState = STATES.includes(state) ? state : 'idle'
  const creature = image ? undefined : creatureOf(look.shape)
  const poke = pokeable && image !== undefined
  // A live mark at rest closes its eyes once nobody has touched the window for a while.
  const doze = live && markState === 'idle'
  useEffect(() => { if (doze) watchDoze() }, [doze])
  useLive(ref, { look, image, size, state: markState, live, gaze, pokeable, seed: fnv1a(String(bot?.id ?? look.shape)), still: creature !== undefined })
  const common = {
    ref,
    className: 'bt-mark',
    'data-shape': image ? 'image' : creature,
    'data-state': markState,
    'data-live': live ? '' : undefined,
    'data-poke': poke ? '' : undefined,
    style: { width: size, height: size },
    role: label ? 'img' : undefined,
    'aria-label': label,
    'aria-hidden': label ? undefined : true,
    onClick: poke ? () => ref.current?.__btLive?.act(engine => engine.poke()) : undefined,
  }
  if (image) return h('span', common, h('img', { className: 'bt-mark-img', src: image, alt: '', draggable: false, onError: () => setBroken(image) }))
  return h('span', common, h('svg', { viewBox: '0 0 100 100', dangerouslySetInnerHTML: { __html: castMarkup(creature, { variant: variantOf(bot?.id), state: markState, size, doze }) } }))
}, (a, b) => sameBotLook(a.bot, b.bot)
  && sameLook(a.look, b.look)
  && a.size === b.size
  && a.state === b.state
  && a.live === b.live
  && a.gaze === b.gaze
  && a.pokeable === b.pokeable
  && a.label === b.label, 'BotMark')

function StarIcon({ size = 8 }) {
  return h('svg', { width: size, height: size, viewBox: '0 0 10 10', 'aria-hidden': true },
    h('path', { d: 'M5 .6l1.3 2.8 3 .3-2.3 2 .7 3L5 7.2 2.3 8.7l.7-3L.7 3.7l3-.3z', fill: '#fff' }))
}
// The small star in a disc that marks a group admin, beside a name.
export function AdminStar() {
  return h('span', { className: 'bt-admin-star', role: 'img', 'aria-label': t('Admin') }, h(StarIcon, { size: 7 }))
}
// A Main Bot wears a large solid star; a group admin wears the small star in a disc.
function MainStar() {
  return h('svg', { viewBox: '0 0 20 20', 'aria-hidden': true },
    h('path', { d: 'M10 2.4l2.29 5.04 5.51.63-4.09 3.74 1.11 5.42L10 14.5l-4.82 2.73 1.11-5.42L2.2 8.07l5.51-.63z' }))
}

// Marks settle with a short squash when a run finishes.
// Done, for a moment, when a piece of work comes to an end: the Bot was busy and is now
// idle or has a reply waiting. Idle and an unread reply count as one (opening the chat
// reads the reply), so the moment runs its course across that change. A question
// answered or a failure is not work done.
const AFTER_WORK = new Set(['idle', 'replied'])
const NOT_WORK = new Set(['alert', 'failed'])
function useSettled(state, id) {
  const after = AFTER_WORK.has(state)
  const before = useRef({ state, id })
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    const was = before.current
    before.current = { state, id }
    if (was.id !== id || !after) { setSettled(false); return undefined }
    if (AFTER_WORK.has(was.state) || NOT_WORK.has(was.state)) return undefined
    setSettled(true)
    const timer = setTimeout(() => setSettled(false), 1800)
    return () => clearTimeout(timer)
  }, [after, id])
  // While the Bot is busy, the latest of what it does: a turn run after a failure is
  // work, and its end is done.
  useEffect(() => { if (!after) before.current = { state, id } })
  return settled
}

export const BotAvatar = memo(function BotAvatar({ bot, size, state = 'idle', main, admin, badge = true, live = true, gaze = false, pokeable = false }) {
  const settled = useSettled(state, bot?.id)
  if (bot === undefined) return h(BotMark, { size })
  const badgeKind = avatarBadge(state, { main, admin, badge })
  return h('span', { className: 'bt-mark', style: { width: size, height: size, '--bt-size': `${size}px` } },
    h(BotMark, { bot, size, state: settled ? 'done' : state, live, gaze, pokeable }),
    badgeKind === 'working' ? h('span', { className: 'bt-badge bt-badge-working', 'aria-label': t('Working'), role: 'img' }) : null,
    badgeKind === 'alert' ? h('span', { className: 'bt-badge bt-badge-alert', 'aria-label': t('Waiting for your answer'), role: 'img' }, '?') : null,
    badgeKind === 'admin' ? h('span', { className: 'bt-badge bt-badge-admin', 'aria-label': t('Admin'), role: 'img' }, h(StarIcon)) : null,
    badgeKind === 'main' ? h('span', { className: 'bt-badge bt-badge-main', 'aria-label': t('Main Bot'), role: 'img' }, h(MainStar)) : null)
}, (a, b) => sameBotLook(a.bot, b.bot)
  && a.size === b.size
  && a.state === b.state
  && a.main === b.main
  && a.admin === b.admin
  && a.badge === b.badge
  && a.live === b.live
  && a.gaze === b.gaze
  && a.pokeable === b.pokeable, 'BotAvatar')

// A creature with the eyes of a state, drawn without hooks.
const castSpan = (creature, size, state) => h('span', { className: 'bt-mark', 'data-shape': creature, style: { width: size, height: size }, 'aria-hidden': true },
  h('svg', { viewBox: '0 0 100 100', dangerouslySetInnerHTML: { __html: castMarkup(creature, { size, state }) } }))

// A department's creature, drawn beside its name. Below the cast's floor the name stands alone.
export function DepartmentMark({ name, size = CAST_FLOOR }) {
  return size < CAST_FLOOR ? null : castSpan(departmentCreature(name), size, 'idle')
}

// Chief speaking for the team, its eyes saying why. Hook-free, so an error fallback can draw it.
export const ChiefMark = ({ state = 'idle', size = 36 }) => castSpan(CHIEF_CREATURE, size, state)

// A group avatar fits its size × size square by default, so it lines up with single Bots' marks:
// two characters, each 0.6 of its side, overlap so the pair spans the square; at two thirds the
// ring left the second only a crescent. `row` lines up to three in a short
// overlapping row and counts the rest, where nothing lines up beside it. Neither shrinks a
// character to a quarter, as a 2×2 grid did.
const FIT_SEATS = 2
const ROW_SEATS = 3
// In a row, a face fills the frame's height up to 24 px, then two thirds of it, so the row stays short.
const clusterFace = size => Math.max(Math.min(size, 24), Math.round(size * 2 / 3))

function sameRoomAvatar(a, b) {
  if (a.size !== b.size || a.row !== b.row || a.room?.id !== b.room?.id || a.room?.avatar?.image !== b.room?.avatar?.image) return false
  const am = a.room?.members ?? []
  const bm = b.room?.members ?? []
  const aById = a.roster?.byId
  const bById = b.roster?.byId
  let ai = 0
  let bi = 0
  let visible = 0
  for (;;) {
    let aBot
    while (ai < am.length && !(aBot = aById?.[am[ai]])) ai += 1
    let bBot
    while (bi < bm.length && !(bBot = bById?.[bm[bi]])) bi += 1
    const aDone = ai >= am.length
    const bDone = bi >= bm.length
    if (aDone !== bDone) return false
    if (aDone) return true
    if (visible < (a.row ? ROW_SEATS : FIT_SEATS) && !sameBotLook(aBot, bBot)) return false
    visible += 1
    ai += 1
    bi += 1
  }
}

export const RoomAvatar = memo(function RoomAvatar({ room, roster, size = 36, row = false }) {
  const [broken, setBroken] = useState('')
  const image = room.avatar?.image
  if (image && image !== broken) return h('span', { className: 'bt-mark', style: { width: size, height: size }, 'aria-hidden': true },
    h('img', { className: 'bt-mark-img', src: image, alt: '', draggable: false, onError: () => setBroken(image) }))
  const members = room.members.map(id => roster.byId[id]).filter(Boolean)
  // A group with one Bot left shows the user beside it.
  const people = members.length === 1 ? [members[0], null] : members
  if (people.length === 0) return h(BotMark, { size })
  // Two faces at 0.6 of a square smaller than this would fall below the cast's floor: the lead
  // creature fills the square alone.
  if (!row && Math.round(size * 0.6) < CAST_FLOOR) return h(BotMark, { bot: people[0], size })
  const shown = people.slice(0, row ? ROW_SEATS : FIT_SEATS)
  const face = row ? clusterFace(size) : Math.round(size * 0.6)
  const step = row ? Math.round(face * 0.75) : size - face
  // Each face after the first cuts a ring around the one before it out of itself, so the leading
  // face, usually the admin, stays whole and the overlap reads on any background.
  const ring = face * 0.46 + face / 16
  const hole = `radial-gradient(circle at ${face / 2 - step}px ${face / 2}px,transparent ${ring}px,#000 ${ring + 0.5}px)`
  return h('span', { className: 'bt-cluster', style: row ? { height: size } : { width: size, height: size } },
    shown.map((bot, index) => {
      const style = { width: face, height: face, marginLeft: index === 0 ? 0 : step - face }
      if (index > 0) Object.assign(style, { WebkitMaskImage: hole, maskImage: hole })
      return h('span', { key: bot?.id ?? 'you', style }, bot
        ? h(BotMark, { bot, size: face })
        : h('span', { className: 'bt-cluster-you', style: { width: face * 0.92, height: face * 0.92, margin: face * 0.04 } }))
    }),
    row && people.length > shown.length ? h('span', { className: 'bt-cluster-more', style: { fontSize: Math.max(10, Math.round(face * 0.46)) } }, `+${people.length - shown.length}`) : null)
}, sameRoomAvatar, 'RoomAvatar')
