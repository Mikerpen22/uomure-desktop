// Modified for uomure: the icon, tray marks and Web app icons are uomure's fish (assets/fish.svg, fish-small.svg);
// the tray has a mark for each of the team's states, the fish wearing Chief's eyes for it.
// Draws the app icon from uomure's fish in assets/fish.svg and writes assets/icon.svg,
// assets/icon.png (1024 px), assets/icon.ico (Windows, 16 to 256 px) and the tray marks:
// assets/tray.ico (Windows), assets/tray.png (Linux), assets/trayTemplate.png with its
// @2x (macOS), each with a -working and a -waiting twin (trayFilesOf in src/tray.mjs), and the per-size PNGs in assets/icons/, which electron-builder installs
// into hicolor/<size>x<size>/apps/ for the Linux menu and taskbar, and the Web app's install icons
// in ../ds-bot/assets/pwa (icon.svg, apple-touch-icon.png, icon-192.png, icon-512.png and
// icon-maskable-512.png).
// Usage: npm run icon. It runs itself again inside Electron, which turns the SVG into PNGs.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mockKeychainArgs } from '../src/legacy.mjs'
import { TRAY_STATES, trayFilesOf } from '../src/tray.mjs'

const here = fileURLToPath(import.meta.url)
const assets = join(dirname(here), '..', 'assets')
const pwa = join(dirname(here), '..', '..', 'ds-bot', 'assets', 'pwa')
const ICO_SIZES = [16, 20, 24, 32, 36, 40, 48, 64, 72, 96, 128, 256]
// The Linux hicolor set: 1024x1024 is not a registered hicolor directory, so a single large
// PNG installs as an unresolvable icon. electron-builder copies these into hicolor/<size>x<size>/apps/.
const HICOLOR_SIZES = [16, 24, 32, 48, 64, 96, 128, 256, 512]
// The tray icon is small: the sizes a notification area shows, and one plain png for Linux.
const TRAY_ICO_SIZES = [16, 20, 24, 32]
const TRAY_PNG_SIZE = 24
// macOS draws a template image itself, in the colour of the menu bar: the fish's ink lines in black,
// on a canvas wider than tall like other menu bar items, so the fish and its eyes read.
const TRAY_TEMPLATE_SIZES = [[24, 16], [48, 32]]
// The Web app's install icons: the Windows-style fuller tile, and the maskable one with the macOS
// margin so a launcher's mask keeps the fish.
const PWA_ICONS = [['apple-touch-icon.png', 180, 0.92], ['icon-192.png', 192, 0.92], ['icon-512.png', 512, 0.92], ['icon-maskable-512.png', 512, 0.805]]

// The fish spans x 11.7..87.8 and y 33.2..69.9 of its 100 box. Drawn smaller than SMALL_BELOW px
// across, it takes the heavier strokes the avatar engine draws at small sizes.
const FISH = { cx: 49.75, cy: 51.55, width: 76.1 }
const SMALL_BELOW = 64
const inner = file => readFileSync(join(assets, file), 'utf8').replace(/^[\s\S]*?<svg[^>]*>/u, '').replace(/<\/svg>\s*$/u, '')
const FISH_MARKUP = { regular: inner('fish.svg'), small: inner('fish-small.svg') }
const fishAt = width => FISH_MARKUP[width < SMALL_BELOW ? 'small' : 'regular']
// The tray's fish in each of the team's states, all at the small weight.
const TRAY_FISH = { idle: FISH_MARKUP.small, working: inner('fish-small-working.svg'), waiting: inner('fish-small-waiting.svg') }
// The template keeps only the ink: the body and its wash would fill solid in the menu bar.
const inkOnly = markup => markup.replace(/<path[^>]*fill="#ffffff"[^>]*\/>/u, '').replace(/<path[^>]*transform="[^"]*"[^>]*\/>/u, '').replaceAll('#1f1f1e', '#000000')
const place = (size, width, markup, height = size) => {
  const scale = width / FISH.width
  return `<g transform="translate(${(size / 2 - FISH.cx * scale).toFixed(2)} ${(height / 2 - FISH.cy * scale).toFixed(2)}) scale(${scale.toFixed(4)})">${markup}</g>`
}

// A superellipse close to the system's rounded-square app tile.
function tile(size, inset) {
  const radius = (size - 2 * inset) / 2
  const center = size / 2
  const points = []
  for (let i = 0; i < 128; i += 1) {
    const angle = (i / 128) * Math.PI * 2
    const at = value => Math.sign(value) * Math.abs(value) ** 0.4
    points.push(`${(center + radius * at(Math.cos(angle))).toFixed(2)} ${(center + radius * at(Math.sin(angle))).toFixed(2)}`)
  }
  return `M${points.join('L')}Z`
}

// `plate`: the tile's share of the canvas. macOS wants a margin around the tile; Windows
// draws its icons nearly edge to edge, so its sizes use a fuller tile.
function iconSvg(plate, size = 1024) {
  const inset = (size * (1 - plate)) / 2
  const fishWidth = (size - 2 * inset) * 0.8
  const path = tile(size, inset)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<defs>
<linearGradient id="plate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#eef1f7"/></linearGradient>
<filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="${size * 0.012}" stdDeviation="${size * 0.012}" flood-color="#000" flood-opacity=".22"/></filter>
</defs>
<path d="${path}" fill="url(#plate)" filter="url(#shadow)"/>
<path d="${path}" fill="none" stroke="rgba(20,20,40,.1)" stroke-width="${size * 0.004}"/>
${place(size, fishWidth, fishAt(fishWidth))}
</svg>
`
}

// The tray mark: the fish alone, so that it still reads at the size of a tray icon. The macOS
// template is its ink alone, because macOS paints it in the colour of the menu bar itself.
function traySvg(size, template = false, state = 'idle', width = size) {
  const fishWidth = width * 0.94
  const fish = template ? inkOnly(TRAY_FISH[state]) : TRAY_FISH[state]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${size}" viewBox="0 0 ${width} ${size}">
${place(width, fishWidth, fish, size)}
</svg>
`
}

// PNG entries in an .ico file, which Windows reads since Vista.
function icoFile(images) {
  const head = Buffer.alloc(6 + 16 * images.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let offset = head.length
  images.forEach(({ size, png }, index) => {
    const at = 6 + 16 * index
    head.writeUInt8(size >= 256 ? 0 : size, at)
    head.writeUInt8(size >= 256 ? 0 : size, at + 1)
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(png.length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...images.map(image => image.png)])
}

// Inside Electron: a page draws each SVG on a canvas of its exact size, so every size is
// drawn from the vectors rather than scaled down from a large bitmap.
async function renderInElectron(jobs) {
  const { BrowserWindow } = await import('electron')
  const page = new BrowserWindow({ show: false })
  await page.loadURL('data:text/html,<!doctype html><title>icon</title>')
  const draw = async (list) => Promise.all(list.map(async ({ svg, size, width = size }) => {
    const image = new Image()
    image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = size
    canvas.getContext('2d').drawImage(image, 0, 0, width, size)
    return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length)
  }))
  const pngs = await page.webContents.executeJavaScript(`(${draw.toString()})(${JSON.stringify(jobs)})`)
  page.destroy()
  return pngs.map(data => Buffer.from(data, 'base64'))
}

if (process.versions.electron) {
  const hicolor = HICOLOR_SIZES.map(size => ({ svg: iconSvg(0.92, size), size }))
  const jobs = [
    { svg: iconSvg(0.805), size: 1024 },
    ...ICO_SIZES.map(size => ({ svg: iconSvg(0.92, size), size })),
    ...TRAY_STATES.flatMap(state => [
      ...TRAY_ICO_SIZES.map(size => ({ svg: traySvg(size, false, state), size })),
      { svg: traySvg(TRAY_PNG_SIZE, false, state), size: TRAY_PNG_SIZE },
      ...TRAY_TEMPLATE_SIZES.map(([width, size]) => ({ svg: traySvg(size, true, state, width), size, width })),
    ]),
    ...hicolor,
    ...PWA_ICONS.map(([, size, plate]) => ({ svg: iconSvg(plate, size), size })),
  ]
  // Not awaited at the top: Electron is ready only after the main module has run.
  const { app } = await import('electron')
  if (process.platform === 'darwin' && !app.commandLine.hasSwitch('use-mock-keychain')) {
    app.commandLine.appendSwitch('use-mock-keychain')
  }
  app.whenReady().then(() => renderInElectron(jobs)).then(([large, ...rest]) => {
    const small = rest.slice(0, ICO_SIZES.length)
    const pwaPngs = rest.slice(-PWA_ICONS.length)
    const hicolorPngs = rest.slice(-HICOLOR_SIZES.length - PWA_ICONS.length, -PWA_ICONS.length)
    const tray = rest.slice(ICO_SIZES.length, rest.length - HICOLOR_SIZES.length - PWA_ICONS.length)
    writeFileSync(join(assets, 'icon.png'), large)
    writeFileSync(join(assets, 'icon.ico'), icoFile(ICO_SIZES.map((size, index) => ({ size, png: small[index] }))))
    const perState = TRAY_ICO_SIZES.length + 1 + TRAY_TEMPLATE_SIZES.length
    for (const [index, state] of TRAY_STATES.entries()) {
      const marks = tray.slice(index * perState, (index + 1) * perState)
      const files = { win32: trayFilesOf('win32', state), darwin: trayFilesOf('darwin', state), linux: trayFilesOf('linux', state) }
      writeFileSync(join(assets, files.win32.file), icoFile(TRAY_ICO_SIZES.map((size, at) => ({ size, png: marks[at] }))))
      writeFileSync(join(assets, files.linux.file), marks[TRAY_ICO_SIZES.length])
      writeFileSync(join(assets, files.darwin.file), marks[TRAY_ICO_SIZES.length + 1])
      writeFileSync(join(assets, files.darwin.retina), marks[TRAY_ICO_SIZES.length + 2])
    }
    mkdirSync(join(assets, 'icons'), { recursive: true })
    for (const [index, size] of HICOLOR_SIZES.entries()) {
      writeFileSync(join(assets, 'icons', `${size}x${size}.png`), hicolorPngs[index])
    }
    for (const [index, [name]] of PWA_ICONS.entries()) writeFileSync(join(pwa, name), pwaPngs[index])
    app.exit(0)
  }).catch((error) => {
    console.error(error)
    app.exit(1)
  })
} else {
  mkdirSync(assets, { recursive: true })
  writeFileSync(join(assets, 'icon.svg'), iconSvg(0.805))
  writeFileSync(join(pwa, 'icon.svg'), iconSvg(0.805))
  // A terminal inside an Electron-based editor may set ELECTRON_RUN_AS_NODE, which would keep Electron plain Node.
  const { ELECTRON_RUN_AS_NODE: _runAsNode, ...env } = process.env
  const electron = createRequire(import.meta.url)('electron')
  const work = mkdtempSync(join(tmpdir(), 'uomure-icon-'))
  let status
  try {
    status = spawnSync(electron, [here, ...mockKeychainArgs(), `--user-data-dir=${work}`], { stdio: 'inherit', env }).status
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
  }
  if (status !== 0) process.exit(status ?? 1)
  console.log('icon: wrote assets/icon.svg, assets/icon.png, assets/icon.ico, the tray marks, the per-size icons in assets/icons/ and the Web app icons in ../ds-bot/assets/pwa/')
}
