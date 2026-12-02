// Writes ../ds-bot/src/client/ink-icon-art.js: every icon the team window draws, in uomure's ink
// hand. The avatar engine's own icons come from its icons.mjs. The rest are drawn here on the
// same 24 box with the engine's construction: each stroke is resampled, wobbled and smoothed,
// and a closed shape runs a little past its start. DRAWN holds shapes in engine form; GLYPHS
// holds the client's earlier geometric icons as path data in their own box, which this script
// flattens to points and inks the same way, so every icon shares one hand and one stroke weight.
// The engine is not part of this repository, so its folder is an argument.
// Usage: node scripts/ink-icons.mjs <avatars folder holding icons.mjs>
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [folder] = process.argv.slice(2)
if (!folder) {
  console.error('ink-icons: usage: node scripts/ink-icons.mjs <avatars folder holding icons.mjs>')
  process.exit(2)
}
const engine = file => import(pathToFileURL(join(resolve(folder), file)).href)
const { arc, inkClosed, inkOpen, rng, rounded, seedOf } = await engine('geometry.mjs')
const { iconParts, ICON_NAMES } = await engine('icons.mjs')

const PI = Math.PI
const BOX = 24
const { width: WIDTH } = iconParts(ICON_NAMES[0])
// The engine's wobble and sample counts; long strokes keep its sample spacing.
const AMP = 0.22
const DENSITY = 1.2
const OVERSHOOT = 3
const DOT = 1.1

const rect = (x0, y0, x1, y1, r) => rounded([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], r)
const circle = (cx, cy, r) => arc(cx, cy, r, r, 0, 2 * PI, 40).slice(0, -1)
const C = pts => ({ pts, closed: true })
const O = pts => ({ pts, closed: false })
const cog = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * 2 * PI, r = i % 2 ? 6.2 : 8.4
  return [12 + r * Math.cos(a), 12 + r * Math.sin(a)]
})

// The icons the approved sheet drew for the desktop chrome that the engine does not have.
const DRAWN = {
  settings: { strokes: [C(rounded(cog, 0.8)), C(circle(12, 12, 2.8))] },
  plug: { strokes: [O([[9, 3.5], [9, 8]]), O([[15, 3.5], [15, 8]]), C(rounded([[6, 8], [18, 8], [18, 12], [12, 17.5], [6, 12]], 3)), O([[12, 17.5], [12, 21]])] },
  people: { strokes: [C(circle(9, 8.5, 3.3)), O(arc(9, 20, 6, 5.5, PI, 2 * PI, 14)), O([[15.5, 5.6], ...arc(15.5, 8.5, 3, 3, -PI / 2, PI / 2, 8).slice(1)]), O([[17, 14.6], ...arc(17, 20, 4.3, 5.5, -PI / 2, 0, 8).slice(1)])] },
  bell: { strokes: [C([[6, 17], ...arc(12, 11, 6, 7, PI, 2 * PI, 16), [18, 17]]), O([[4.5, 17], [19.5, 17]]), O(arc(12, 18.5, 2.2, 2, 0, PI, 8))] },
  stop: { strokes: [C(rect(7, 7, 17, 17, 2))] },
  check: { strokes: [O([[5.5, 12.5], [10, 17], [18.5, 7.5]])] },
  close: { strokes: [O([[6.5, 6.5], [17.5, 17.5]]), O([[17.5, 6.5], [6.5, 17.5]])] },
  copy: { strokes: [C(rect(8.5, 8.5, 19.5, 19.5, 2)), O([[15.5, 5.5], [15.5, 4.5], [4.5, 4.5], [4.5, 15.5], [5.5, 15.5]])] },
  more: { strokes: [], dots: [[6, 12, 1.5], [12, 12, 1.5], [18, 12, 1.5]] },
  refresh: { strokes: [O(arc(12, 12, 7, 7, -PI * 0.35, PI * 1.45, 26)), O([[17.5, 3.5], [18.5, 7.6], [14.4, 8.4]])] },
  alert: { strokes: [C(rounded([[12, 3.5], [21, 19.5], [3, 19.5]], 2.5)), O([[12, 9.5], [12, 13.5]])], dots: [[12, 16.6, 1.1]] },
  // A level meter's five bars, for voice chat.
  wave: { strokes: [[3, 7.5, 5], [6.5, 4.5, 11], [10, 2.5, 15], [13.5, 5.5, 9], [17, 8, 4]].map(([x, y, height]) => O([[x * 1.2, (y + 0.8) * 1.2], [x * 1.2, (y + height - 0.8) * 1.2]])) },
  grip: { strokes: [], dots: [[9, 6], [15, 6], [9, 12], [15, 12], [9, 18], [15, 18]].map(([x, y]) => [x, y, 1.4]) },
  'arrow-right': { strokes: [O([[5, 12], [19, 12]]), O([[14, 7], [19, 12], [14, 17]])] },
}

// The client's earlier icons, as path data on a `box` × `box` canvas (20 unless named).
const GLYPHS = {
  'arrow-up': ['M10 16V4', 'M5 9l5-5 5 5'],
  'arrow-down': ['M10 4v12', 'M5 11l5 5 5-5'],
  share: ['M10 12.5V3', 'M6.5 6.5L10 3l3.5 3.5', 'M4 11v4.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V11'],
  'chevron-left': ['M12.5 4.5L7 10l5.5 5.5'],
  'chevron-right': ['M7.5 4.5L13 10l-5.5 5.5'],
  'chevron-up': ['M5 12.5L10 7.5l5 5'],
  cloud: ['M6.5 15.25H5.75a3.25 3.25 0 0 1-.55-6.45 4.75 4.75 0 0 1 9.2-1.1 3.75 3.75 0 0 1 .1 7.55H13.5'],
  'cloud-arrow': ['M10 9.75v7', 'M7.75 14.5L10 16.75l2.25-2.25'],
  'cloud-check': ['M7.75 13.25l1.75 1.75 3-3.25'],
  smile: ['M10 3.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z', 'M7.3 11.6a3.4 3.4 0 0 0 5.4 0', 'M7.75 8.25h.01', 'M12.25 8.25h.01'],
  reply: ['M8 5L4 9l4 4', 'M4 9h7.5a4.5 4.5 0 0 1 4.5 4.5V15'],
  globe: ['M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M3 10h14', 'M10 3c2 2.2 2.9 4.5 2.9 7S12 14.8 10 17c-2-2.2-2.9-4.5-2.9-7S8 5.2 10 3z'],
  move: ['M3.5 10h9.5', 'M9.5 6l4 4-4 4', 'M16.5 4.5v11'],
  download: ['M10 3.5v9', 'M6.5 9.5L10 13l3.5-3.5', 'M4 16h12'],
  gauge: ['M3.5 13.5a6.5 6.5 0 1 1 13 0', 'M10 13.5l3-4', 'M10 13.5h.01'],
  phone: ['M7 2.5h6A1.5 1.5 0 0 1 14.5 4v12a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 16V4A1.5 1.5 0 0 1 7 2.5z', 'M9 15h2'],
  calendar: ['M5.5 5h9A1.5 1.5 0 0 1 16 6.5v8a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5z', 'M4 8.75h12', 'M7.25 3.5v3', 'M12.75 3.5v3'],
  connector: ['M7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z', 'M18 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z', 'M7 10h6'],
  switch: ['M4 7h9.5', 'M10.5 3.5L14 7l-3.5 3.5', 'M16 13H6.5', 'M9.5 9.5L6 13l3.5 3.5'],
  'sign-out': ['M8.5 17H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h2.5', 'M10 10h6.5', 'M13.5 7l3 3-3 3'],
  'sign-in': ['M11.5 3H14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2.5', 'M3.5 10H10', 'M7 7l3 3-3 3'],
  paperclip: ['M15.5 9.5l-5.6 5.6a3.4 3.4 0 0 1-4.8-4.8l6.1-6.1a2.25 2.25 0 0 1 3.2 3.2l-6 6a1.1 1.1 0 0 1-1.6-1.6l5.5-5.5'],
  text: ['M4 5h12', 'M4 8.5h12', 'M4 12h9', 'M4 15.5h6'],
  clock: ['M10 3.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z', 'M10 6.5V10l2.5 1.5'],
  pin: ['M12.5 3l4.5 4.5-3 1.5-2.5 2.5.5 3.5-1.5 1.5L7 13 3.5 16.5', 'M7 13l-3.5-3.5L5 8l3.5.5L11 6l1.5-3'],
  // The pinned chat's small pushpin, head up and to the right.
  'pin-mark': ['M14.2 3.4l2.4 2.4a.9.9 0 0 1-1.3 1.3l-.3-.3-2.9 2.9c-1 1-1.1 2.6-.4 4l.3.7-1 1-6.7-6.7 1-1 .7.3c1.4.7 3 .6 4-.4l2.9-2.9-.3-.3a.9.9 0 0 1 1.3-1.3z', 'M7.6 12.4l-3.6 3.6'],
  unread: ['M10 3.5a4.5 4.5 0 0 0-4.5 4.5v3L4 13.5h12L14.5 11V8', 'M8.3 16a1.8 1.8 0 0 0 3.4 0', 'M15.5 3.2a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2z'],
  pencil: ['M9 4H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3', 'M14.3 3.7a1.6 1.6 0 0 1 2.3 2.3L10.5 12l-3 .8.8-3z'],
  diff: ['M5.5 3.5h5l4 4v9h-9z', 'M10.5 3.5V8h4', 'M7.5 11h5', 'M7.5 13.5h3'],
  file: ['M5.5 3.5h5.5l3.5 3.5v9.5h-9z', 'M11 3.5V7h3.5'],
  paste: ['M7.5 3.75h5a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1z', 'M6.5 5.25H6A1.5 1.5 0 0 0 4.5 6.75v8A1.5 1.5 0 0 0 6 16.25h8a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 14 5.25h-.5'],
  image: ['M3.5 4.5h13A1.5 1.5 0 0 1 18 6v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 2 14V6a1.5 1.5 0 0 1 1.5-1.5z', 'M6.5 8.2h.01', 'M3 14l4.2-4.2 3.2 3.2 2.4-2.2 4.2 3.2'],
  'list-check': ['M4 6l1.5 1.5L8 5', 'M10.5 6.25h5.5', 'M4 10.5l1.5 1.5L8 9.5', 'M10.5 10.75h5.5', 'M4.5 15h1.5', 'M10.5 15h5.5'],
  code: ['M7 6.5L3.5 10 7 13.5', 'M13 6.5L16.5 10 13 13.5', 'M11.2 4.5l-2.4 11'],
  info: ['M10 3.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z', 'M10 9.25v4', 'M10 6.6h.01'],
  shield: ['M10 2.75l6 2.5v4.5c0 3.7-2.55 6.45-6 7.5-3.45-1.05-6-3.8-6-7.5v-4.5z'],
  'shield-alert': ['M10 2.75l6 2.5v4.5c0 3.7-2.55 6.45-6 7.5-3.45-1.05-6-3.8-6-7.5v-4.5z', 'M10 6.75v3.5', 'M10 13.25h.01'],
  star: ['M10 3l2.1 4.3 4.7.7-3.4 3.3.8 4.7L10 13.8 5.8 16l.8-4.7L3.2 8l4.7-.7z'],
  sparkle: ['M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6z'],
  eye: ['M2.5 10s2.8-4.75 7.5-4.75S17.5 10 17.5 10s-2.8 4.75-7.5 4.75S2.5 10 2.5 10z', 'M10 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'],
  hide: ['M3 3l14 14', 'M8.6 5.2A7.6 7.6 0 0 1 10 5c4.5 0 7 5 7 5a12.6 12.6 0 0 1-2 2.6', 'M12.2 14.5A6.8 6.8 0 0 1 10 15c-4.5 0-7-5-7-5a12.4 12.4 0 0 1 3-3.4', 'M8.5 8.5a2 2 0 0 0 3 3'],
  'thumb-up': ['M6.5 9.25v7.25H4a1 1 0 0 1-1-1v-5.25a1 1 0 0 1 1-1z', 'M6.5 9.25l2.8-5.5a1.5 1.5 0 0 1 2.7 1.1l-.65 3.15h4.1a1.5 1.5 0 0 1 1.46 1.84l-1.12 4.75a1.5 1.5 0 0 1-1.46 1.16H6.5'],
  'thumb-down': ['M6.5 10.75V3.5H4a1 1 0 0 0-1 1v5.25a1 1 0 0 0 1 1z', 'M6.5 10.75l2.8 5.5a1.5 1.5 0 0 0 2.7-1.1l-.65-3.15h4.1a1.5 1.5 0 0 0 1.46-1.84l-1.12-4.75a1.5 1.5 0 0 0-1.46-1.16H6.5'],
  trash: ['M3.5 5.5h13', 'M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5', 'M5 5.5l.7 10A1.5 1.5 0 0 0 7.2 17h5.6a1.5 1.5 0 0 0 1.5-1.5l.7-10', 'M8.5 9v4.5', 'M11.5 9v4.5'],
  duplicate: ['M7 7h8.5v9.5H7z', 'M4.5 13V3.5H13', 'M11.25 9.5v4.5', 'M9 11.75h4.5'],
  person: ['M10 3.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z', 'M4 16.5c.7-3 3.1-4.8 6-4.8s5.3 1.8 6 4.8'],
  archive: ['M3.5 4.5h13v3h-13z', 'M4.5 7.5v8h11v-8', 'M8.5 10.5h3'],
  stack: ['M10 3.5l6.5 3.25L10 10 3.5 6.75z', 'M3.5 10L10 13.25 16.5 10', 'M3.5 13.25L10 16.5l6.5-3.25'],
  spinner: ['M10 3.5a6.5 6.5 0 1 1-6.5 6.5'],
  sliders: ['M4 6.5h5', 'M12.5 6.5H16', 'M4 13.5h4', 'M11.5 13.5H16', 'M10.5 4.5v4', 'M9.5 11.5v4'],
  memory: ['M5.5 3.5h8A1.5 1.5 0 0 1 15 5v10a1.5 1.5 0 0 1-1.5 1.5h-8z', 'M5.5 3.5v13', 'M8.5 7.5h3.5', 'M8.5 10.5h2.5', 'M12 3.5v4l1-.8 1 .8'],
  terminal: ['M4.5 4h11A1.5 1.5 0 0 1 17 5.5v9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4z', 'M6.5 8l2.5 2.5L6.5 13', 'M11 13h3.5'],
  folder: ['M3 6A1.5 1.5 0 0 1 4.5 4.5h3.2l1.8 2h6A1.5 1.5 0 0 1 17 8v6.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z'],
  monitor: ['M3.5 4.5h13A1.5 1.5 0 0 1 18 6v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 2 13V6a1.5 1.5 0 0 1 1.5-1.5z', 'M8 17.5h4', 'M10 14.5v3'],
  side: ['M4.5 4h11A1.5 1.5 0 0 1 17 5.5v6a1.5 1.5 0 0 1-1.5 1.5H9L5.5 16v-3h-1A1.5 1.5 0 0 1 3 11.5v-6A1.5 1.5 0 0 1 4.5 4z', 'M6.5 7h7', 'M6.5 10h4.5'],
  goal: ['M15.1 8.8A6.5 6.5 0 1 1 11.2 4.9', 'M9 8a3 3 0 1 0 0 6 3 3 0 1 0 0-6', 'M9 11l7.5-7.5', 'M14.6 2.8v2.6h2.6'],
  chats: ['M3.5 5.5A1.5 1.5 0 0 1 5 4h7a1.5 1.5 0 0 1 1.5 1.5V10A1.5 1.5 0 0 1 12 11.5H8L5 14v-2.5A1.5 1.5 0 0 1 3.5 10z', 'M13.5 7.5H15A1.5 1.5 0 0 1 16.5 9v4.5A1.5 1.5 0 0 1 15 15v2l-2.5-2h-3A1.5 1.5 0 0 1 8 13.5V13'],
  im: ['M6.5 3.5h7A1.5 1.5 0 0 1 15 5v10a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 5 15V5a1.5 1.5 0 0 1 1.5-1.5z', 'M8 15.8h4', 'M8 6.5h4A1 1 0 0 1 13 7.5v2a1 1 0 0 1-1 1h-2.5L8 12v-5.5A1 1 0 0 1 8 6.5z'],
  queue: ['M4 6h12', 'M4 10h12', 'M4 14h8', 'M14 12.5l2 1.5-2 1.5'],
  layers: ['M10 3.5L3 7.25 10 11l7-3.75z', 'M3 10.5L10 14.25l7-3.75', 'M3 13.75L10 17.5l7-3.75'],
  blocks: ['M3.5 3.5h5v5h-5z', 'M3.5 11.5h5v5h-5z', 'M11.5 11.5h5v5h-5z', 'M14 3.5l2.5 2.5L14 8.5 11.5 6z'],
  send: ['M16.8 3.5L9.5 10.8', 'M16.8 3.5l-4.6 13-2.7-5.7-5.7-2.7z'],
  compass: ['M10 3.25a6.75 6.75 0 1 1 0 13.5 6.75 6.75 0 0 1 0-13.5z', 'M12.9 7.1l-1.7 4.1-4.1 1.7 1.7-4.1z'],
  palette: ['M10 3.25a6.75 6.75 0 1 0 0 13.5h1.2a1.7 1.7 0 0 0 1.2-2.9 1.7 1.7 0 0 1 1.2-2.9h1.2a2.2 2.2 0 0 0 2.1-2.5A6.75 6.75 0 0 0 10 3.25z', 'M7.1 8.6h.01', 'M9.5 6.6h.01', 'M12.7 7.6h.01'],
  keyboard: ['M3 6.5A1.5 1.5 0 0 1 4.5 5h11A1.5 1.5 0 0 1 17 6.5v7A1.5 1.5 0 0 1 15.5 15h-11A1.5 1.5 0 0 1 3 13.5z', 'M5.5 8.25h1', 'M8.5 8.25h1', 'M11.5 8.25h1', 'M14 8.25h.5', 'M5.5 10.75h1', 'M13.5 10.75h1', 'M7.75 12.25h4.5'],
  puzzle: ['M8 3.5a1.5 1.5 0 0 1 3 0v1.25h3.5a1 1 0 0 1 1 1v3.5h1.25a1.5 1.5 0 0 1 0 3H15.5v3.25a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1H8z'],
  overview: ['M4.8 3h2.4A1.8 1.8 0 0 1 9 4.8v2.4A1.8 1.8 0 0 1 7.2 9H4.8A1.8 1.8 0 0 1 3 7.2V4.8A1.8 1.8 0 0 1 4.8 3z', 'M12.8 3h2.4A1.8 1.8 0 0 1 17 4.8v2.4A1.8 1.8 0 0 1 15.2 9h-2.4A1.8 1.8 0 0 1 11 7.2V4.8A1.8 1.8 0 0 1 12.8 3z', 'M4.8 11h2.4A1.8 1.8 0 0 1 9 12.8v2.4A1.8 1.8 0 0 1 7.2 17H4.8A1.8 1.8 0 0 1 3 15.2v-2.4A1.8 1.8 0 0 1 4.8 11z', 'M12.8 11h2.4a1.8 1.8 0 0 1 1.8 1.8v2.4a1.8 1.8 0 0 1-1.8 1.8h-2.4a1.8 1.8 0 0 1-1.8-1.8v-2.4a1.8 1.8 0 0 1 1.8-1.8z'],
  mail: ['M4.5 4.5h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z', 'M3 5.5l7 5 7-5'],
  feedback: ['M4 4.5h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-3.5 3v-3H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z', 'M10 7v2.6', 'M10 11.4h.01'],
  key: ['M6.75 6.75a3.25 3.25 0 1 1 0 6.5 3.25 3.25 0 0 1 0-6.5z', 'M10 10h7', 'M14.25 10v2.5', 'M16.75 10v1.8'],
  withdraw: ['M7.5 6.5L4 10l3.5 3.5', 'M4.5 10h7a4 4 0 0 1 0 8H9'],
  import: ['M10 3.5v8', 'M6.75 8.5L10 11.75l3.25-3.25', 'M4.5 13.25v1.25A1.5 1.5 0 0 0 6 16h8a1.5 1.5 0 0 0 1.5-1.5v-1.25'],
  document: ['M6 3.5h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z', 'M7 7.5h6', 'M7 10.5h6', 'M7 13.5h3.5'],
  wrap: ['M3.5 5.5h13', 'M3.5 10h10a2.5 2.5 0 0 1 0 5H10', 'M12 13l-2 2 2 2', 'M3.5 14.5h3.5'],
  minus: ['M4.5 10h11'],
  'open-external': ['M11 4h5v5', 'M16 4l-7 7', 'M15 11.5V15a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 15V6.5A1.5 1.5 0 0 1 5.5 5H9'],
  reset: { box: 16, paths: ['M2.8 6.5A5.5 5.5 0 1 1 4 11.8', 'M2.5 3.2v3.4h3.4'] },
}

// SVG path data to point lists, one per subpath, with whether it closes. Curves and arcs are
// sampled finely; the inking resamples them anyway.
const NUMBER = /[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gu
function cubic(p0, p1, p2, p3, n = 10) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n, u = 1 - t
    return [0, 1].map(k => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k])
  })
}
function ellipticArc([x1, y1], rx, ry, degrees, large, sweep, [x2, y2]) {
  rx = Math.abs(rx); ry = Math.abs(ry)
  if (rx === 0 || ry === 0) return [[x2, y2]]
  const phi = (degrees * PI) / 180, c = Math.cos(phi), s = Math.sin(phi)
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2
  const xp = c * dx + s * dy, yp = -s * dx + c * dy
  const fit = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry)
  if (fit > 1) { rx *= Math.sqrt(fit); ry *= Math.sqrt(fit) }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)))
  const cxp = (k * rx * yp) / ry, cyp = (-k * ry * xp) / rx
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2
  const angle = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const t1 = angle(1, 0, (xp - cxp) / rx, (yp - cyp) / ry)
  let dt = angle((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry)
  if (!sweep && dt > 0) dt -= 2 * PI
  else if (sweep && dt < 0) dt += 2 * PI
  const n = Math.max(2, Math.ceil(Math.abs(dt) / (PI / 16)))
  return Array.from({ length: n }, (_, i) => {
    const t = t1 + (dt * (i + 1)) / n, ex = rx * Math.cos(t), ey = ry * Math.sin(t)
    return [c * ex - s * ey + cx, s * ex + c * ey + cy]
  })
}
function subpaths(d) {
  const tokens = d.match(NUMBER)
  const out = []
  let i = 0, op = '', at = [0, 0], start = [0, 0], control = null, current = null
  const num = () => Number(tokens[i++])
  const point = relative => { const x = num(), y = num(); return relative ? [at[0] + x, at[1] + y] : [x, y] }
  const add = pts => { current.pts.push(...pts); at = pts.at(-1) }
  while (i < tokens.length) {
    if (/[a-zA-Z]/u.test(tokens[i])) op = tokens[i++]
    const relative = op === op.toLowerCase()
    const kind = op.toUpperCase()
    let next = null
    if (kind === 'M') {
      at = point(relative); start = at
      current = { pts: [at], closed: false }
      out.push(current)
      op = relative ? 'l' : 'L'
    } else if (kind === 'L') add([point(relative)])
    else if (kind === 'H') add([[relative ? at[0] + num() : num(), at[1]]])
    else if (kind === 'V') add([[at[0], relative ? at[1] + num() : num()]])
    else if (kind === 'C' || kind === 'S') {
      const c1 = kind === 'C' ? point(relative) : control ? [2 * at[0] - control[0], 2 * at[1] - control[1]] : at
      const c2 = point(relative), end = point(relative)
      add(cubic(at, c1, c2, end)); next = c2
    } else if (kind === 'Q') {
      const q = point(relative), end = point(relative)
      add(cubic(at, [at[0] + (2 / 3) * (q[0] - at[0]), at[1] + (2 / 3) * (q[1] - at[1])], [end[0] + (2 / 3) * (q[0] - end[0]), end[1] + (2 / 3) * (q[1] - end[1])], end))
    } else if (kind === 'A') {
      const rx = num(), ry = num(), rotation = num(), large = num() === 1, sweep = num() === 1
      add(ellipticArc(at, rx, ry, rotation, large, sweep, point(relative)))
    } else if (kind === 'Z') {
      current.closed = true
      at = start
    } else throw new Error(`ink-icons: unsupported path command ${op} in ${d}`)
    control = next
  }
  return out
}

const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05
function lengthOf(pts, closed) {
  const path = closed ? [...pts, pts[0]] : pts
  let sum = 0
  for (let k = 1; k < path.length; k += 1) sum += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1])
  return sum
}
function shapesOf(source) {
  const { box = 20, paths } = Array.isArray(source) ? { paths: source } : source
  const scale = BOX / box
  const strokes = [], dots = []
  for (const sub of paths.flatMap(subpaths)) {
    const pts = sub.pts.map(([x, y]) => [x * scale, y * scale]).filter((p, k, all) => k === 0 || !near(p, all[k - 1]))
    const closed = sub.closed || (pts.length > 2 && near(pts[0], pts.at(-1)))
    if (closed && near(pts[0], pts.at(-1))) pts.pop()
    if (pts.length === 1 || lengthOf(pts, false) < 0.2) dots.push([...pts[0], DOT])
    else strokes.push(closed ? C(pts) : O(pts))
  }
  return { strokes, dots }
}

const fmt = n => Number(n.toFixed(2))
function inked(name, icon) {
  const rand = rng(seedOf(name))
  return {
    strokes: icon.strokes.map(({ pts, closed }) => {
      const length = lengthOf(pts, closed)
      return closed
        ? inkClosed(pts, Math.max(48, Math.ceil(length * DENSITY)), AMP, OVERSHOOT, rand)
        : inkOpen(pts, Math.max(17, Math.ceil(length * DENSITY)), AMP, rand)
    }),
    dots: (icon.dots ?? []).map(dot => dot.map(fmt)),
  }
}

const art = {}
for (const name of ICON_NAMES) {
  const p = iconParts(name)
  art[name] = { strokes: p.strokes.map(s => s.d), dots: p.dots.map(dot => [dot.cx, dot.cy, dot.r].map(fmt)) }
}
for (const [name, icon] of Object.entries(DRAWN)) art[name] = inked(name, icon)
for (const [name, source] of Object.entries(GLYPHS)) {
  if (Object.hasOwn(art, name)) throw new Error(`ink-icons: ${name} is drawn twice`)
  art[name] = inked(name, shapesOf(source))
}

const module = `// Generated by app/scripts/ink-icons.mjs from uomure's avatar engine; do not edit.
// Every icon the team window draws, in uomure's ink hand on a ${BOX}-unit box: per icon its inked
// strokes as path data and its dots as [cx, cy, r]. All of them share one stroke width.
export const INK_ICON_BOX = ${BOX}
export const INK_ICON_WIDTH = ${WIDTH}
export const INK_ICONS = ${JSON.stringify(art)}
`
writeFileSync(new URL('../../ds-bot/src/client/ink-icon-art.js', import.meta.url), module)
console.log(`ink-icons: wrote ../ds-bot/src/client/ink-icon-art.js (${Object.keys(art).length} icons, ${(module.length / 1024).toFixed(0)} KB)`)
