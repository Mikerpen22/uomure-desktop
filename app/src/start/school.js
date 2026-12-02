// Added for uomure: the school's motion, with no DOM so that it runs in tests. Forty small fish
// swim as one herd round Chief (separation, alignment and cohesion), and the start's state picks
// where they go: `orbit` circles Chief while something runs, `rest` fans them into two wings
// either side of Chief to leave the space below free, `out` sends them off to the right while the
// team's address is asked, and `reel` sends one group to each teammate, which they wake and tow
// into a row. Positions are CSS px of the page, times ms of the school's own clock.
export const FISH_COUNT = 40
// A woken teammate waits this long before its group tows it.
export const TOW_DELAY_MS = 260
const ORBIT_R = 62
// A fish further out than this swims faster, to catch up with the school. Nearer in, its top speed
// stays fixed: a top speed that grew with the distance would need ever more pull to hold a faster
// fish on its circle, and over a slow start the school would spiral out across the page.
const CATCH_UP_FROM = 2 * ORBIT_R
// The most a fish turns in a second: it swims round, it never flips in a frame.
const TURN = 7
// A fish settling into its wing turns to face Chief as it glides in, below this speed, at this
// rate; once it faces Chief to within REST_AIM it stops turning, so its drift can't swing its head.
const REST_GLIDE = 50
const REST_TURN = 3.5
const REST_AIM = 0.06
// At rest each fish drifts this far round its place, once every few seconds: alive, never still.
const DRIFT = 1.6
const SEPARATION = 11
const NEIGHBOURS = 40
// The tow: a critically damped spring, so a teammate comes to rest in its slot without overshoot.
const TOW_K = 70
const TOW_DAMP = 2 * Math.sqrt(TOW_K)

const rng = (seed) => {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
}

/**
 * @param {{ chief: { x: number, y: number }, width: number, count?: number, seed?: number }} options
 */
export function createSchool({ chief, width, count = FISH_COUNT, seed = 7 }) {
  const r = rng(seed)
  const x = new Float32Array(count), y = new Float32Array(count), vx = new Float32Array(count), vy = new Float32Array(count)
  const pace = new Float32Array(count), head = new Float32Array(count), alpha = new Float32Array(count).fill(1)
  const group = new Int8Array(count).fill(-1)
  // They swim in from the left as a herd.
  for (let i = 0; i < count; i += 1) {
    x[i] = -30 - r() * 170
    y[i] = chief.y - 40 + r() * 120
    vx[i] = 230 + r() * 40
    vy[i] = -10 + r() * 20
    pace[i] = 0.82 + r() * 0.36
  }
  // Two wings either side of Chief, four fish deep, loosely placed so they read as a school.
  const rest = Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? 1 : -1, k = Math.floor(i / 2), row = k % 4, col = Math.floor(k / 4)
    const x0 = chief.x + side * (62 + col * 15 + row * 5) + (r() - 0.5) * 4
    const y0 = chief.y - 26 + row * 17 + col * 1.5 + (r() - 0.5) * 5
    return { x: x0, y: y0, phase: r() * Math.PI * 2, sway: (2 * Math.PI) / (4 + r() * 3) }
  })
  const away = Array.from({ length: count }, (_, i) => ({ x: width + 100 + (i % 5) * 14, y: chief.y - 30 + (i % 7) * 9 }))
  const school = {
    count, x, y, head, alpha, t: 0, mode: 'orbit',
    // The reel: where each teammate sleeps and the slot of the row it is towed to; when its group
    // reached it, where it is now, and when the whole row came to rest.
    seats: [], slots: [], arrived: [], carry: [], settled: null,
    team(seats, slots) {
      school.seats = seats.map(p => ({ ...p }))
      school.slots = slots.map(p => ({ ...p }))
      school.arrived = seats.map(() => null)
      school.carry = seats.map(p => ({ x: p.x, y: p.y, vx: 0, vy: 0 }))
      school.settled = null
      group.fill(-1)
      alpha.fill(1)
    },
    docked: g => Math.hypot(school.carry[g].x - school.slots[g].x, school.carry[g].y - school.slots[g].y) < 6,
    /** Advances the school by dt seconds (call it with small steps, such as 1/60). */
    step(dt) {
      const mode = school.mode === 'reel' && school.seats.length === 0 ? 'orbit' : school.mode
      const teams = school.seats.length
      if (mode === 'reel' && group[0] === -1) for (let i = 0; i < count; i += 1) group[i] = i % teams
      if (mode !== 'reel') group.fill(-1)
      const w = school.t / 1000
      for (let i = 0; i < count; i += 1) {
        let sx = 0, sy = 0, avx = 0, avy = 0, cx = 0, cy = 0, n = 0
        for (let j = 0; j < count; j += 1) {
          if (j === i) continue
          const dx = x[j] - x[i], dy = y[j] - y[i], d2 = dx * dx + dy * dy
          if (d2 < SEPARATION * SEPARATION && d2 > 0.01) { const d = Math.sqrt(d2); sx -= (dx / d) * (SEPARATION - d); sy -= (dy / d) * (SEPARATION - d) }
          if (group[j] === group[i] && d2 < NEIGHBOURS * NEIGHBOURS) { avx += vx[j]; avy += vy[j]; cx += dx; cy += dy; n += 1 }
        }
        let ax = sx * 14, ay = sy * 14, max
        if (mode !== 'rest' && n) { ax += (avx / n - vx[i]) * 1.1 + (cx / n) * 1.2; ay += (avy / n - vy[i]) * 1.1 + (cy / n) * 1.2 }
        if (mode === 'orbit') {
          const ox = x[i] - chief.x, oy = y[i] - chief.y, d = Math.hypot(ox, oy) || 1, pull = (ORBIT_R - d) * 2.2
          ax += (ox / d) * pull - (oy / d) * 26
          ay += (oy / d) * pull + (ox / d) * 26
          max = (72 + Math.max(0, d - CATCH_UP_FROM) * 1.3) * pace[i]
        } else if (mode === 'rest') {
          const p = rest[i]
          const px = p.x + Math.sin(w * p.sway + p.phase) * DRIFT, py = p.y + Math.cos(w * p.sway * 0.77 + p.phase) * DRIFT * 0.75
          const dx = px - x[i], dy = py - y[i], d = Math.hypot(dx, dy) || 1
          max = 200 * pace[i]
          const want = max * Math.min(1, d / 90)
          ax = sx * 10 + ((dx / d) * want - vx[i]) * 4
          ay = sy * 10 + ((dy / d) * want - vy[i]) * 4
        } else if (mode === 'out') {
          const dx = away[i].x - x[i], dy = away[i].y - y[i], d = Math.hypot(dx, dy) || 1
          max = 330 * pace[i]
          ax += ((dx / d) * max - vx[i]) * 2.2
          ay += ((dy / d) * max - vy[i]) * 2.2
        } else {
          const g = group[i], goal = school.arrived[g] !== null ? school.carry[g] : school.seats[g]
          const dx = goal.x - x[i], dy = goal.y - y[i], d = Math.hypot(dx, dy) || 1
          max = 520 * pace[i]
          const want = max * Math.min(1, d / 140)
          ax += ((dx / d) * want - vx[i]) * 5
          ay += ((dy / d) * want - vy[i]) * 5
          // Once their teammate is in its slot, its fish fade where they are.
          if (school.arrived[g] !== null && school.docked(g)) alpha[i] = Math.max(0, alpha[i] - dt * (d < 26 ? 4 : 1.4))
        }
        vx[i] += ax * dt
        vy[i] += ay * dt
        const speed = Math.hypot(vx[i], vy[i]), least = mode === 'orbit' ? 26 : 0
        const k = speed > max ? max / speed : speed < least && speed > 0 ? least / speed : 1
        vx[i] *= k
        vy[i] *= k
        if (mode === 'rest' && Math.hypot(rest[i].x - x[i], rest[i].y - y[i]) < 3) { vx[i] *= 0.85; vy[i] *= 0.85 }
      }
      for (let i = 0; i < count; i += 1) {
        x[i] += vx[i] * dt
        y[i] += vy[i] * dt
        // A swimming fish faces where it swims; one settling into its wing faces Chief. Heads are
        // kept in -π..π, which pond.js reads to keep a fish upright.
        const speed = Math.hypot(vx[i], vy[i]), moving = speed > (mode === 'rest' ? REST_GLIDE : 14)
        if (!moving && mode !== 'rest') continue
        const aim = moving ? Math.atan2(vy[i], vx[i]) : Math.atan2(chief.y - y[i], chief.x - x[i])
        const turn = (aim - head[i] + Math.PI * 3) % (Math.PI * 2) - Math.PI
        const slack = moving ? 0 : REST_AIM, most = (moving ? TURN : REST_TURN) * dt
        if (Math.abs(turn) > slack) head[i] = ((head[i] + Math.max(-most, Math.min(most, turn - Math.sign(turn) * slack)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI
      }
      if (mode === 'reel') reel(dt)
      school.t += dt * 1000
    },
  }
  function reel(dt) {
    const t = school.t
    for (let g = 0; g < school.seats.length; g += 1) {
      if (school.arrived[g] === null) {
        let nearest = Infinity
        for (let i = 0; i < count; i += 1) if (group[i] === g) nearest = Math.min(nearest, Math.hypot(x[i] - school.seats[g].x, y[i] - school.seats[g].y))
        if (nearest < 16) school.arrived[g] = t
      }
      const at = school.arrived[g]
      if (at === null || t - at < TOW_DELAY_MS) continue
      const c = school.carry[g], slot = school.slots[g]
      c.vx += (-TOW_K * (c.x - slot.x) - TOW_DAMP * c.vx) * dt
      c.vy += (-TOW_K * (c.y - slot.y) - TOW_DAMP * c.vy) * dt
      c.x += c.vx * dt
      c.y += c.vy * dt
    }
    if (school.settled === null && school.arrived.every((a, g) => a !== null && school.docked(g))) school.settled = t
  }
  return school
}

/**
 * Where the school goes and how Chief looks, from the start window's snapshot: it circles Chief
 * while something runs, fans out when a card or a failure needs the space below, swims out while
 * the team's address is asked, and reels the team in at the hand-off.
 */
export function schoolOf(snap) {
  const card = snap.card ?? {}
  if (snap.view === 'handoff') return { mode: 'reel', eyes: 'idle' }
  if (snap.view === 'failed' || snap.view === 'viewFailed') return { mode: 'rest', eyes: 'blocked' }
  if (snap.view === 'watchdog') return { mode: 'rest', eyes: 'waiting' }
  if (snap.view === 'card' && card.kind === 'copying') return { mode: 'orbit', eyes: 'working' }
  if (snap.view === 'card' && card.kind === 'join') return card.why === 'working' ? { mode: 'out', eyes: 'working' } : { mode: 'rest', eyes: card.why ? 'waiting' : 'idle' }
  if (snap.view === 'card') return { mode: 'rest', eyes: ['importFailed', 'moveFailed'].includes(card.kind) ? 'blocked' : 'idle' }
  return { mode: 'orbit', eyes: 'working' }
}

/** Where a team of `n` sleeps (a loose band above the status line) and the row it is towed into. */
export function teamLayout(n, { width, row, band }) {
  const size = 40, gap = 18
  const span = n * size + (n - 1) * gap
  const slots = Array.from({ length: n }, (_, i) => ({ x: width / 2 - span / 2 + size / 2 + i * (size + gap), y: row }))
  const step = Math.min(70, (width - 2 * 120) / Math.max(1, n - 1))
  const seats = Array.from({ length: n }, (_, i) => ({ x: width / 2 - ((n - 1) * step) / 2 + i * step + ((i * 37) % 23) - 11, y: band + ((i * 53) % 28) - 14 }))
  return { size, slots, seats }
}
