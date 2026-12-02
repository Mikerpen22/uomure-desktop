// Modified for uomure: uomure's school round Chief in place of the whale and its ring, a status line,
// and uomure's Join card (an address and a personal token).
// The start page: binds window.dsBotStart and applies each full snapshot to the page: the school
// (pond.js), the status line, the hint row, the cards, the hidden stage list, focus and the live
// region. Every motion follows a snapshot: the school circles Chief while something runs, fans
// out when a card needs the space below, swims out while the team's address is asked, and reels
// the team in once the team view has said who is in it. Text is set only through textContent
// (and text nodes), never as markup.
import { fill as fillIn, t } from './text.mjs'
import { ARRIVE_MS, createPond, settle } from './pond.js'
import { schoolOf } from './school.js'

const root = document.documentElement
const asked = new URLSearchParams(location.search).get('start')
const START = ['first', 'later', 'moving'].includes(asked) ? asked : 'first'
const resume = performance.getEntriesByType('navigation')[0]?.type === 'reload'
// The main process shows the window by itself after PAINT_WAIT_MS (3 s) and OPEN_MS.
const HELD_MAX_MS = 3500
// After the team is in its row: a beat for its eyes, then the team window takes over.
const HANDOFF_HOLD_MS = 400
const HANDOFF_DONE_MS = 260
const bridge = window.dsBotStart
if (resume) root.dataset.resume = ''
// The page shows nothing but the empty band (html:not([data-start])) without the preload's bridge.
if (bridge) root.dataset.start = START
const rm = matchMedia('(prefers-reduced-motion: reduce)')
const reduced = () => rm.matches || root.dataset.effects === 'off'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
// The window shows see-through once this page has painted and turns opaque a moment later
// (start-window.mjs OPEN_MS); the snapshot then says `shown`. Until then the school waits off to
// the left and Chief sleeps.
let onScreen = () => {}
const begin = bridge && !resume ? new Promise((resolve) => { onScreen = resolve }) : Promise.resolve()
if (bridge && !resume) setTimeout(() => onScreen(), HELD_MAX_MS)
// A card first rises once the school has circled Chief and fanned out to make room for it.
const roomMade = begin.then(() => sleep(resume || reduced() ? 0 : ARRIVE_MS))

const $ = selector => document.querySelector(selector)
const live = $('.live'), statusMain = $('.status-main'), statusMeta = $('.status-meta')
const captionText = $('.caption-text')
const placeEl = $('.place'), placeText = $('.place-text')
const pond = createPond({ root: $('.pond'), reduced, begin, resume })
const CODE = new Set(['path', 'dataDir', 'workspace'])
let lang = 'zh'
let s = null
const say = (key, vars) => t(lang, key, vars)

// ---- text ----
const sigs = new WeakMap()
function render(el, vars = {}) {
  const key = el.dataset.t.replace(/\{(\w+)\}/gu, (all, name) => vars[name] ?? '')
  // Odd parts are placeholders: {name}, or {name|one|many} for an English count.
  const parts = say(key).split(/\{(\w+(?:\|[^}]*)?)\}/u)
  const valueOf = (part) => {
    const value = vars[part.split('|')[0]]
    if (value === undefined || value === null) return ''
    return part.includes('|') ? fillIn(`{${part}}`, vars) : String(value)
  }
  const sig = parts.map((part, i) => (i % 2 ? `\u0001${valueOf(part)}` : part)).join('')
  if (sigs.get(el) === sig) return
  sigs.set(el, sig)
  el.replaceChildren(...parts.map((part, i) => {
    if (i % 2 === 0) return part
    const value = valueOf(part)
    return CODE.has(part) ? Object.assign(document.createElement('code'), { textContent: value }) : value
  }))
}
const HTML_LANG = { zh: 'zh-CN', 'zh-TW': 'zh-TW', ja: 'ja', ko: 'ko', es: 'es', fr: 'fr', de: 'de', en: 'en' }
function renderStatic() {
  root.lang = HTML_LANG[lang] ?? lang ?? 'en'
  for (const el of document.querySelectorAll('.track [data-t], .footrow [data-t]')) render(el)
  $('.track').setAttribute('aria-label', say('status.track'))
  for (const st of document.querySelectorAll('.station')) st.querySelector('.sr').textContent = say(`status.state.${st.dataset.state}`)
  if (s) { fillBlock(shown); placeUI(s.place); timeUI() }
}
// Where the data goes, centred in the footer with a grey 〔换个位置…〕: on a first start (the main
// process sends no place on a reinstall or once a copied team lives there), and on a later start
// whose drive is down to a fifth of its room at the start. The drive and its free space on
// Windows, the folder elsewhere.
function placeUI(place) {
  // The failure page has its own buttons; the 180 s question still lets the place change.
  const on = START !== 'moving' && place !== null && typeof place === 'object' && !['failed', 'viewFailed', 'handoff'].includes(s?.view)
  placeEl.hidden = !on
  if (!on) return
  const key = place.drive ? (place.free ? 'foot.place.drive' : 'foot.place.driveOnly') : place.free ? 'foot.place.path' : 'foot.place.pathOnly'
  placeText.textContent = say(key, place)
}
function varsOf(snap) {
  const card = snap.card ?? {}
  const update = snap.update ?? {}
  const vars = { ...card }
  if (snap.view === 'failed' || snap.view === 'viewFailed') {
    vars.reason = snap.failure?.reason ?? 'other'
    vars.lead = snap.failure?.running && vars.reason === 'engine' ? 'stopped' : vars.reason
  }
  if ((card.kind === 'importFailed' || card.kind === 'moveFailed') && card.reason) vars.reason = say(`reason.copy.${card.reason}`)
  if (card.kind === 'newerUpdating') vars.p = card.percent ?? 0
  if (update.version) Object.assign(vars, { version: update.version, p: update.percent ?? 0, a: update.received ?? 0, b: update.total ?? 0 })
  return vars
}
function announce(text) { if (text) live.textContent = text }

// ---- the voice: the first line of a failure, the team view that failed, and the 180 s question ----
const VOICES = { failed: 'voice.failed', viewFailed: 'voice.viewFailed', watchdog: 'voice.watchdog' }
function voiceWant() {
  if (s.view === 'failed' && s.failure?.running) return 'voice.stopped'
  return VOICES[s.view] ?? ''
}

// ---- the hand-off ----
// The hand-off: the team view is ready and says who is in it. The school reels the team into a
// row, Chief and the team look done, and the team window takes Chief over where it is (the
// landing) or simply fades in.
let handing = false
let teamReady = false
async function handoff(snap) {
  if (handing) return
  handing = true
  await pond.reel(Array.isArray(snap.roster) ? snap.roster : [])
  teamReady = true
  pond.eyes('done')
  statusUI()
  await sleep(HANDOFF_HOLD_MS)
  bridge?.act('handoffShow', s?.landing ? { whale: pond.chiefBox() } : undefined)
  await sleep(HANDOFF_DONE_MS)
  bridge?.act('handoffDone')
  pond.stop()
}

// ---- the status line ----
// One line for what runs: the data folder, the copy (with its share), the engine (with the
// seconds once a start is slow), the team view, and Ready once the team is in its row. None while
// a card or a failure needs the space, and none in front of a join until the team opens.
function statusWant() {
  if (s.view === 'handoff') return [teamReady ? 'line.ready' : 'line.team', '']
  const copying = s.view === 'card' && s.card?.kind === 'copying'
  if (!['boot', 'moving'].includes(s.view) && !copying) return ['', '']
  if (s.start === 'join' && s.phase !== 'team') return ['', '']
  if (copying) return ['line.import', `${String(Math.round(Math.max(0, Math.min(1, s.card.arc ?? 0)) * 100))}%`]
  const ms = bootMs()
  return [`line.${s.phase}`, s.phase === 'engine' && ms >= 10000 ? say('line.seconds', { s: Math.floor(ms / 1000) }) : '']
}
const line = { key: '', run: 0 }
function statusUI() {
  if (!s) return
  const [key, meta] = statusWant()
  const text = key ? say(key) : ''
  statusMeta.textContent = meta
  if (key === line.key) { if (statusMain.textContent !== text) statusMain.textContent = text; return }
  const had = line.key
  line.key = key
  const mine = (line.run += 1)
  const swap = () => { if (mine !== line.run) return; statusMain.textContent = text; if (text && !reduced()) statusMain.animate([{ opacity: 0, translate: '0 4px' }, { opacity: 1, translate: '0 0' }], { duration: 130, easing: 'ease-out' }) }
  if (!had || reduced()) { swap(); return }
  statusMain.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 -4px' }], { duration: 110, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {}).then(() => { if (mine === line.run) { for (const a of statusMain.getAnimations()) a.cancel(); swap() } })
}

// ---- the hidden stage list, for screen readers ----
// Each stage of this start (the snapshot's phases) is pending, active, done or failed; a stage
// that turns active or done is announced.
const stations = [...document.querySelectorAll('.station')]
function stagesUI() {
  const phases = Array.isArray(s.phases) ? s.phases : ['data', 'engine', 'team']
  const done = s.done ?? []
  const failed = ['failed', 'viewFailed'].includes(s.view) || s.card?.kind === 'importFailed'
  for (const st of stations) {
    const phase = st.dataset.phase
    st.hidden = !phases.includes(phase)
    const state = s.view === 'handoff' || done.includes(phase) ? 'done' : phase === s.phase ? (failed ? 'failed' : 'active') : 'pending'
    if (st.dataset.state === state) continue
    st.dataset.state = state
    st.toggleAttribute('aria-current', state === 'active')
    st.querySelector('.sr').textContent = say(`status.state.${state}`)
    if (state === 'active' || state === 'done') announce(say(`status.sr.${state}`, { phase: say(`status.phase.${phase}`) }))
  }
}

// ---- the hint row ----
// Empty unless room runs short: a short drive's one-line note for the first 10 s. Nothing shows
// while a card, the 180 s question or a failure is up.
function hintWant() {
  if (s.view !== 'boot' && s.view !== 'moving') return ['', {}]
  return [s.hint && bootMs() < 10000 ? 'hint.space' : '', { ...s.hint }]
}
// The main process's boot clock: ms at the wall time `at`, paused while a card waits on the user.
const bootMs = () => { const c = s?.clock; if (!c) return 0; return c.running ? c.ms + Math.max(0, Date.now() - c.at) : c.ms }
let tick = 0
// Runs on every snapshot and on each second of the boot clock: the hint's 10 s and the seconds.
function timeUI() {
  clearTimeout(tick)
  if (!s) return
  const ms = bootMs()
  const sec = Math.floor(ms / 1000)
  const [key, vars] = hintWant()
  caption(key, vars)
  statusUI()
  if ((s.view === 'boot' || s.view === 'moving') && s.clock?.running) tick = setTimeout(timeUI, (sec + 1) * 1000 - ms + 4)
}
let captionKey = ''
let captionTimer = 0
function caption(key, vars) {
  const text = key ? say(key, vars) : ''
  if (key !== captionKey) {
    const had = captionKey
    captionKey = key
    clearTimeout(captionTimer)
    const show = () => { captionText.textContent = text; captionText.toggleAttribute('data-on', Boolean(key)) }
    if (had) { delete captionText.dataset.on; captionTimer = setTimeout(show, 160) } else show()
  } else if (key && captionText.textContent !== text) captionText.textContent = text
}

// ---- the cards ----
// One card at a time rises into the space under the school: it fades in from 8 px lower on a
// critically damped curve, and the one before fades out where it is.
const RISE = (() => { const n = 24, end = settle(420); return `linear(${Array.from({ length: n + 1 }, (_, i) => (settle((i / n) * 420) / end).toFixed(4)).join(',')})` })()
const blockEl = name => (name ? $(`.card[data-kind="${name}"]`) : null)
let shown = ''
let sheetRun = 0
function blockFor(snap) {
  if (snap.view === 'handoff') return ''
  if (snap.view === 'failed' || snap.view === 'viewFailed' || snap.view === 'watchdog') return snap.view
  // The copy has no card: the status line says how far it is.
  if (snap.view === 'card') return snap.card?.kind === 'copying' ? '' : snap.card?.kind ?? ''
  return ''
}
function leave(el, jump) {
  if (!el || el.hidden) return
  if (jump || reduced()) { el.hidden = true; return }
  el.inert = true
  const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' })
  a.finished.catch(() => {}).then(() => { if (blockEl(shown) !== el) el.hidden = true; el.inert = false; a.cancel() })
}
async function showBlock(name, jump) {
  if (name === shown) return
  const mine = (sheetRun += 1)
  leave(blockEl(shown), jump)
  shown = name
  const el = blockEl(name)
  if (!el) return
  if (!jump) { await roomMade; if (mine !== sheetRun) return }
  for (const a of el.getAnimations()) a.cancel()
  el.inert = false
  el.hidden = false
  fillBlock(name)
  if (!jump && !reduced()) el.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 420, easing: RISE })
  else if (!jump) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 })
  if (name === 'join') focusJoin(el)
  else [...el.querySelectorAll('.btn[data-look=primary]')].find(b => b.checkVisibility())?.focus({ preventScroll: true })
  announce(cardWords(el, name))
}
// What a new card says to a screen reader: its first line and its first visible sentence.
function cardWords(el, name) {
  if (name === 'watchdog') return say('voice.watchdog')
  const title = el.querySelector('.card-title')
  const lead = [...el.querySelectorAll('.lead')].find(p => p.checkVisibility())
  return [title?.textContent, lead?.textContent].filter(Boolean).join(' ')
}

// ---- card contents ----
function fillBlock(name) {
  const el = blockEl(name)
  if (!el || !s) return
  const vars = varsOf(s)
  const before = name === 'join' ? joinTops(el) : null
  // A card with variants shows the parts of its own (data-why) only; the others stay empty, so
  // that a screen reader does not read them.
  for (const node of el.querySelectorAll('[data-why]')) {
    node.hidden = node.dataset.why !== s.card?.why
    if (node.hidden && node.dataset.t) { node.textContent = ''; sigs.delete(node) }
  }
  for (const node of el.querySelectorAll('[data-t]')) if (!node.closest('.copied, [data-why][hidden]')) render(node, vars)
  const voice = el.querySelector('[data-voice]')
  if (voice) voice.textContent = say(voiceWant())
  if (name === 'missing') missing(el)
  if (name === 'recommend' || name === 'rejected') recommend(el)
  if (name === 'import') importCard(el)
  if (name === 'failed') failed(el)
  if (name === 'moveFailed') el.querySelector('[data-old]').dataset.look = s.card?.why === 'copy' ? 'soft' : 'primary'
  if (name === 'join') joinCard(el, before)
}
// uomure's Join card: the fields carry their names as labels and placeholders; the address the
// main process sends fills an empty field once, and the token never comes back. Why the last try
// failed opens under the field it is about (start.html .slot): the address (invalid, unreachable)
// or the token (wrong, limited, signed out), which shakes when it did not open the team.
const URL_WHYS = new Set(['invalid', 'unreachable'])
let joinWhy
function joinCard(el, before) {
  for (const field of el.querySelectorAll('[data-t-label]')) {
    field.placeholder = say(field.dataset.tLabel)
    field.setAttribute('aria-label', field.placeholder)
  }
  const url = el.querySelector('[name=url]'), token = el.querySelector('[name=token]')
  if (url.value === '' && s.card?.url) url.value = s.card.url
  const why = s.card?.why
  const working = why === 'working'
  const button = el.querySelector('[data-act=join]')
  button.disabled = working
  button.toggleAttribute('data-busy', working)
  if (why === joinWhy) return
  const was = joinWhy
  joinWhy = why
  if (working) return
  if (why) token.value = ''
  const bad = why === undefined ? null : URL_WHYS.has(why) ? url : token
  for (const field of [url, token]) field.toggleAttribute('aria-invalid', field === bad)
  glide(el, before)
  if (why === 'wrong' && was === 'working' && !reduced()) {
    token.animate(Array.from({ length: 13 }, (_, i) => ({ translate: `${(7 * Math.sin((i / 12) * Math.PI * 6) * (1 - i / 12)).toFixed(2)}px 0` })), { duration: 420, easing: 'linear' })
  }
  focusJoin(el)
}
function focusJoin(el) {
  const url = el.querySelector('[name=url]')
  ;(url.value === '' || URL_WHYS.has(joinWhy) ? url : el.querySelector('[name=token]')).focus()
}
// An error line opening under its field pushes what is below it down; what moves glides there
// on transforms (FLIP), so the card never animates its layout.
const joinBelow = el => [...el.querySelectorAll('.join-field[name=token], .slot[data-slot=token], .card-actions')]
const joinTops = el => joinBelow(el).map(node => node.getBoundingClientRect().top)
function glide(el, before) {
  if (reduced() || el.hidden || !before) return
  joinBelow(el).forEach((node, i) => {
    const dy = before[i] - node.getBoundingClientRect().top
    if (Math.abs(dy) > 0.5) node.animate([{ translate: `0 ${dy.toFixed(1)}px` }, { translate: '0 0' }], { duration: 350, easing: RISE })
  })
}
function join(form) {
  bridge?.act('join', { url: form.url.value, token: form.token.value })
}
let missSeen = 0
let missTimer = 0
function missing(el) {
  const count = Number(s.card?.missedRetry ?? 0)
  if (!count || count === missSeen) return
  missSeen = count
  const lineEl = el.querySelector('.miss')
  lineEl.hidden = false
  clearTimeout(missTimer)
  missTimer = setTimeout(() => {
    const a = lineEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160 })
    a.finished.catch(() => {}).then(() => { lineEl.hidden = true; a.cancel() })
  }, 4000)
}
// The recommended-drive card: the question and 〔放到 D 盘〕 only with a drive to recommend,
// 〔仍然放在 C 盘〕 only when the default place works but its drive is short on space. A
// rejected pick keeps the buttons of the card it came from (card.keep says whether it had
// 〔仍然放在 C 盘〕).
function recommend(el) {
  const card = s.card
  const rec = Boolean(card.rec)
  const keep = card.kind === 'rejected' ? Boolean(card.keep) : card.reason === 'space'
  const ask = el.querySelector('.ask')
  if (ask) ask.hidden = !rec
  for (const node of el.querySelectorAll('[data-rec]')) node.hidden = !rec
  for (const node of el.querySelectorAll('[data-norec]')) node.hidden = rec
  for (const node of el.querySelectorAll('[data-keep]')) node.hidden = !keep
}
function toggleMore(button, open = button.getAttribute('aria-expanded') !== 'true') {
  button.setAttribute('aria-expanded', String(open))
  button.closest('.card').querySelector('.more').hidden = !open
}
let modelsSig = ''
function importCard(el) {
  const card = s.card
  for (const box of el.querySelectorAll('input[data-opt]')) box.checked = Boolean(card.options?.[box.dataset.opt])
  const sig = JSON.stringify(card.models ?? [])
  if (sig === modelsSig) return
  modelsSig = sig
  el.querySelector('.models').replaceChildren(...(card.models ?? []).map((model) => {
    const button = Object.assign(document.createElement('button'), { className: 'btn', type: 'button', textContent: model.label })
    Object.assign(button.dataset, { look: 'soft', act: 'importModel', detail: model.id })
    const item = document.createElement('li')
    item.append(button)
    return item
  }))
}
function toggleModels(button, open = button.getAttribute('aria-expanded') !== 'true') {
  button.setAttribute('aria-expanded', String(open))
  button.closest('.card').querySelector('.models').hidden = !open
}
// The update banner's download bar never runs backwards.
const bars = new WeakMap()
function bar(el, fraction) {
  const f = Math.max(bars.get(el) ?? 0, Math.max(0, Math.min(1, fraction || 0)))
  bars.set(el, f)
  el.style.scale = `${f} 1`
}
// The recovery card. 〔换个位置…〕 and 〔用新的空白团队开始…〕 show only when the main process can
// carry them out (failure.places).
function failed(el) {
  for (const node of el.querySelectorAll('[data-places]')) node.hidden = !s.failure?.places
  const update = s.update
  const banner = el.querySelector('.banner')
  banner.hidden = !update
  if (update) for (const part of banner.querySelectorAll('[data-u]')) part.hidden = part.dataset.u !== update.state
  el.querySelector('[data-main]').dataset.look = update && update.state !== 'failed' ? 'soft' : 'primary'
  if (update?.state === 'downloading') bar(banner.querySelector('.bar-fill'), (update.percent ?? 0) / 100)
}
function toggleDetails(button) {
  const card = button.closest('.card')
  const log = card.querySelector('.log')
  const open = button.getAttribute('aria-expanded') !== 'true'
  button.setAttribute('aria-expanded', String(open))
  const pre = log.querySelector('pre')
  log.hidden = !open
  pre.textContent = open ? (s.failure?.log ?? s.card?.log ?? []).slice(-200).join('\n') : ''
  if (!open) return
  pre.parentElement.scrollTop = 1e6
  card.querySelector('.card-scroll')?.scrollTo({ top: button.offsetTop - 18 })
}
function copiedLabel(button) {
  button.classList.add('copied')
  button.textContent = say('btn.copied')
  setTimeout(() => { button.classList.remove('copied'); sigs.delete(button); render(button) }, 1600)
}

// ---- input ----
document.addEventListener('click', (event) => {
  const button = event.target.closest?.('button[data-act]')
  if (!button) return
  const name = button.dataset.act
  const value = button.dataset.detail
  if (name === 'toggleDetails') return toggleDetails(button)
  if (name === 'toggleMore') return toggleMore(button)
  if (name === 'toggleModels') return toggleModels(button)
  if (name === 'copyDetails') copiedLabel(button)
  if (name === 'importModel') toggleModels(button.closest('.card').querySelector('[data-act=toggleModels]'), false)
  if (name === 'join') { join(button.closest('.card').querySelector('form')); return }
  bridge?.act(name, value === undefined ? undefined : { value })
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.closest?.('.join-form')) { event.preventDefault(); if (s?.card?.why !== 'working') join(event.target.form) }
})
document.addEventListener('change', (event) => {
  const box = event.target.closest?.('input[data-opt]')
  if (box) bridge?.act('importOption', { option: box.dataset.opt, value: box.checked })
})

// ---- snapshots ----
let applied = false
function apply(next) {
  const jump = !applied && resume
  s = next
  if ((next.lang ?? 'zh') !== lang || !applied) { lang = next.lang ?? 'zh'; renderStatic() }
  const motion = next.motion ?? 'normal'
  if (root.dataset.motion !== motion) root.dataset.motion = motion
  const effects = next.effects ?? 'full'
  if (root.dataset.effects !== effects) root.dataset.effects = effects
  // Linux draws a system title bar, so the page has no band of its own.
  root.dataset.frame = next.frame === 'system' ? 'system' : 'band'
  root.dataset.view = next.view
  placeUI(next.place)
  const name = blockFor(next)
  if (name !== shown) showBlock(name, jump)
  else fillBlock(name)
  const { mode, eyes } = schoolOf(next)
  if (next.view === 'handoff') void handoff(next)
  else { pond.mode(mode); pond.eyes(eyes) }
  stagesUI()
  timeUI()
  if (next.shown) onScreen()
  // The window shows once this first state is on screen (start-window.mjs 'painted').
  if (!applied) requestAnimationFrame(() => requestAnimationFrame(() => { bridge?.act('painted') }))
  applied = true
}
renderStatic()
bridge?.onState(apply)
