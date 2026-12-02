// Added for uomure: the start page's school (src/start/school.js) runs without a page, so its
// promises are checked here on the real simulation: where the fish go in each state, that no fish
// swims over the status line or a card, and that the team comes to rest in its row without
// overshooting it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSchool, schoolOf, teamLayout, TOW_DELAY_MS } from '../src/start/school.js'
import { ARRIVE_MS, CHIEF, REEL_MAX_MS, settle } from '../src/start/pond.js'

const STEP = 1 / 60
const WIDTH = 720
// start.css: the status line's top is 76 px above the stage's bottom, the card sheet starts at 236.
const STATUS_FROM_BOTTOM = 76
const SHEET_TOP = 236
// pond.js: the row, and how far above the bottom the team sleeps.
const ROW_Y = 262
const BAND_FROM_BOTTOM = 140
const FISH_HALF = 6.5
// The stage is 540 high, or 516 in a window of 500 (start.css lifts it 16 px).
const HEIGHTS = [540, 516]

function run(school, mode, ms, each = () => {}) {
  school.mode = mode
  for (let t = 0; t < ms; t += STEP * 1000) {
    school.step(STEP)
    each(school)
  }
}
const lowest = school => Math.max(...Array.from(school.y, (y, i) => (school.alpha[i] > 0 ? y : -Infinity))) + FISH_HALF

const farthest = school => Math.max(...Array.from(school.x, (x, i) => Math.hypot(x - CHIEF.x, school.y[i] - CHIEF.y)))

// A slow start keeps the school circling for minutes: it must stay round Chief, above the status
// line, however long that is (a catch-up speed that grew with the distance once let it spiral out).
test('the school circles Chief for as long as the start runs, and stays round it', () => {
  for (const seed of [1, 7, 42]) {
    const school = createSchool({ chief: CHIEF, width: WIDTH, seed })
    run(school, 'orbit', 2500)
    assert.ok(farthest(school) < 2.5 * 62, `seed ${String(seed)}: not round Chief after 2.5 s`)
    let far = 0
    let low = -Infinity
    run(school, 'orbit', 120_000, (s) => { far = Math.max(far, farthest(s)); low = Math.max(low, lowest(s)) })
    assert.ok(far < 2.5 * 62, `seed ${String(seed)}: a fish swam ${far.toFixed(0)} px from Chief`)
    assert.ok(low < Math.min(...HEIGHTS) - STATUS_FROM_BOTTOM, `seed ${String(seed)}: a fish reached ${low.toFixed(1)}`)
  }
})

test('the school fans into wings that leave the card\'s space free', () => {
  const school = createSchool({ chief: CHIEF, width: WIDTH })
  let low = -Infinity
  run(school, 'orbit', ARRIVE_MS, (s) => { low = Math.max(low, lowest(s)) })
  run(school, 'rest', 3000, (s) => { low = Math.max(low, lowest(s)) })
  assert.ok(low < SHEET_TOP, `a fish reached ${low.toFixed(1)}, over the card at ${String(SHEET_TOP)}`)
  // Two wings, one either side of Chief, none on Chief itself.
  const left = Array.from(school.x).filter(x => x < CHIEF.x - CHIEF.size / 2).length
  const right = Array.from(school.x).filter(x => x > CHIEF.x + CHIEF.size / 2).length
  assert.deepEqual([left, right], [school.count / 2, school.count / 2])
})

// A resting fish turns to face Chief and then holds still: a turn of a fixed step each frame
// would overshoot its angle and flicker back and forth for as long as the card is up.
test('a resting fish turns to face Chief, then holds still', () => {
  const school = createSchool({ chief: CHIEF, width: WIDTH })
  run(school, 'orbit', ARRIVE_MS)
  run(school, 'rest', 6000)
  // How far each fish turns in the next second, back and forth counted alike.
  const path = new Float64Array(school.count)
  let last = Array.from(school.head)
  run(school, 'rest', 1000, (s) => { s.head.forEach((h, i) => { path[i] += Math.abs(h - last[i]) }); last = Array.from(s.head) })
  const most = Math.max(...path)
  assert.ok(most < 0.01, `a fish turned ${most.toFixed(3)} rad in a second at rest`)
})

// A fish that reverses swims round: a head set straight from its velocity once flipped a slowing
// fish end for end in one frame, and a fish that stopped first then spun on the spot.
test('a fish never turns more than a few degrees in a frame, through every state', () => {
  const school = createSchool({ chief: CHIEF, width: WIDTH })
  let most = 0
  let last = Array.from(school.head)
  const each = (s) => {
    s.head.forEach((h, i) => { most = Math.max(most, Math.abs(((h - last[i] + Math.PI * 3) % (Math.PI * 2)) - Math.PI)) })
    last = Array.from(s.head)
  }
  for (const [mode, ms] of [['orbit', ARRIVE_MS], ['rest', 3000], ['out', 2500], ['rest', 6000], ['orbit', 3000], ['rest', 4000]]) run(school, mode, ms, each)
  assert.ok(most < 0.12, `a fish turned ${(most * 180 / Math.PI).toFixed(1)}° in one frame`)
  // And the wings face Chief once they have settled.
  const off = Array.from(school.head, (h, i) => Math.abs(((h - Math.atan2(CHIEF.y - school.y[i], CHIEF.x - school.x[i]) + Math.PI * 3) % (Math.PI * 2)) - Math.PI))
  assert.ok(Math.max(...off) < 0.1, `a resting fish faces ${(Math.max(...off) * 180 / Math.PI).toFixed(0)}° off Chief`)
})

test('while the team\'s address is asked the school swims out of the window, above the card', () => {
  const school = createSchool({ chief: CHIEF, width: WIDTH })
  run(school, 'orbit', ARRIVE_MS)
  run(school, 'rest', 1500)
  let low = -Infinity
  run(school, 'out', 2500, (s) => { low = Math.max(low, lowest(s)) })
  assert.ok(Array.from(school.x).every(x => x - FISH_HALF > WIDTH), 'a fish is still in the window')
  assert.ok(low < SHEET_TOP, `a fish reached ${low.toFixed(1)}`)
  // And it comes back when the Gateway has answered.
  run(school, 'rest', 3000)
  assert.ok(Array.from(school.x).every(x => x > 0 && x < WIDTH))
})

test('the reel wakes every teammate and tows it into its row, without overshoot, in time', () => {
  for (const height of HEIGHTS) {
    for (let n = 1; n <= 10; n += 1) {
      const school = createSchool({ chief: CHIEF, width: WIDTH })
      run(school, 'orbit', ARRIVE_MS)
      const { slots, seats } = teamLayout(n, { width: WIDTH, row: ROW_Y, band: height - BAND_FROM_BOTTOM })
      school.team(seats, slots)
      // The direction each teammate is towed in: it may slow into its slot but never pass it.
      const along = seats.map((seat, g) => ({ x: seat.x - slots[g].x, y: seat.y - slots[g].y, d: Math.hypot(seat.x - slots[g].x, seat.y - slots[g].y) }))
      let low = -Infinity
      let towedEarly = false
      run(school, 'reel', REEL_MAX_MS, (s) => {
        low = Math.max(low, lowest(s))
        s.carry.forEach((c, g) => {
          const past = ((c.x - slots[g].x) * along[g].x + (c.y - slots[g].y) * along[g].y) / along[g].d
          assert.ok(past > -0.5, `n=${String(n)}: teammate ${String(g)} passed its slot by ${(-past).toFixed(2)} px`)
          const at = s.arrived[g]
          if ((at === null || s.t - at < TOW_DELAY_MS) && Math.hypot(c.x - seats[g].x, c.y - seats[g].y) > 0.01) towedEarly = true
        })
      })
      assert.equal(towedEarly, false, `n=${String(n)}: a teammate moved before its fish woke it`)
      assert.notEqual(school.settled, null, `n=${String(n)}, height ${String(height)}: the row did not come to rest in ${String(REEL_MAX_MS)} ms`)
      assert.ok(low < height - STATUS_FROM_BOTTOM, `n=${String(n)}, height ${String(height)}: a fish reached ${low.toFixed(1)}, over the status line`)
    }
  }
})

test('the row is centred, its teammates apart, and they sleep above the status line', () => {
  for (let n = 1; n <= 10; n += 1) {
    const { size, slots, seats } = teamLayout(n, { width: WIDTH, row: ROW_Y, band: 540 - BAND_FROM_BOTTOM })
    assert.ok(Math.abs((slots[0].x + slots.at(-1).x) / 2 - WIDTH / 2) < 1e-9)
    for (let i = 1; i < n; i += 1) assert.ok(slots[i].x - slots[i - 1].x >= size + 18 - 1e-9)
    for (const seat of seats) {
      assert.ok(seat.x - size / 2 > 0 && seat.x + size / 2 < WIDTH)
      assert.ok(seat.y + size / 2 < 540 - STATUS_FROM_BOTTOM)
    }
  }
})

test('a reel with no teammates is a plain orbit', () => {
  const school = createSchool({ chief: CHIEF, width: WIDTH })
  school.team([], [])
  run(school, 'reel', 3000)
  assert.equal(school.settled, null)
  assert.ok(farthest(school) < 2.5 * 62)
})

// Motion follows the start, never a script: each state of the start window's snapshot has its place.
test('the school goes where the start is: round Chief while it runs, aside for a card, out while Join asks', () => {
  const cases = [
    [{ view: 'boot' }, 'orbit', 'working'],
    [{ view: 'moving' }, 'orbit', 'working'],
    [{ view: 'card', card: { kind: 'copying', arc: 0.4 } }, 'orbit', 'working'],
    [{ view: 'card', card: { kind: 'join' } }, 'rest', 'idle'],
    [{ view: 'card', card: { kind: 'join', why: 'working' } }, 'out', 'working'],
    [{ view: 'card', card: { kind: 'join', why: 'wrong' } }, 'rest', 'waiting'],
    [{ view: 'card', card: { kind: 'join', why: 'unreachable' } }, 'rest', 'waiting'],
    [{ view: 'card', card: { kind: 'recommend' } }, 'rest', 'idle'],
    [{ view: 'card', card: { kind: 'importFailed' } }, 'rest', 'blocked'],
    [{ view: 'watchdog' }, 'rest', 'waiting'],
    [{ view: 'failed' }, 'rest', 'blocked'],
    [{ view: 'viewFailed' }, 'rest', 'blocked'],
    [{ view: 'handoff', roster: ['scroll'] }, 'reel', 'idle'],
  ]
  for (const [snap, mode, eyes] of cases) assert.deepEqual(schoolOf(snap), { mode, eyes }, JSON.stringify(snap))
})

test('the cards rise on a critically damped curve: it climbs to 1 and never passes it', () => {
  let last = 0
  for (let ms = 0; ms <= 2000; ms += 5) {
    const v = settle(ms)
    assert.ok(v >= last && v <= 1, `${String(ms)} ms: ${String(v)}`)
    last = v
  }
  assert.ok(settle(600) > 0.999)
})
