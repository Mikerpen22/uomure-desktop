// Modified for uomure: the tray's fish wears Chief's eyes for the team (setImage, TRAY_STATES).
// The system tray: the way back to a hidden window and an explicit Quit entry.

// The team's state, as the tray's fish shows it with Chief's eyes: open when all is well,
// glancing while Bots work, half-closed when something waits on the person.
export const TRAY_STATES = Object.freeze(['idle', 'working', 'waiting'])
export const isTrayState = value => TRAY_STATES.includes(value)
/**
 * The tray mark's files in assets/ for a platform and a state: Windows takes an .ico, macOS a
 * template image with its @2x that the menu bar paints in its own colour, Linux a png.
 * @param {string} platform
 * @param {string} state one of TRAY_STATES
 * @returns {{ file: string, retina?: string }}
 */
export function trayFilesOf(platform, state) {
  const suffix = state === 'idle' ? '' : `-${state}`
  if (platform === 'win32') return { file: `tray${suffix}.ico` }
  if (platform === 'darwin') return { file: `trayTemplate${suffix}.png`, retina: `trayTemplate${suffix}@2x.png` }
  return { file: `tray${suffix}.png` }
}

/**
 * @param {{
 *   Tray: new (image: object) => object,
 *   Menu: { buildFromTemplate: (template: object[]) => object },
 *   platform: string,
 *   image: object,
 *   tooltip: string,
 *   open: { label: string, run: () => void },
 *   quit: { label: string, run: () => void },
 *   computer?: { onAction: (kind: string, botId: string | null) => void },
 *   log?: Pick<Console, 'warn'>,
 * }} options the mark, the tooltip and the two entries of the menu
 * @returns {{ tray: object, relabel: () => void, setComputer: (entries: object[]) => void, setImage: (image: object) => void, dispose: () => void }}
 */
export function createTray({ Tray, Menu, platform, image, tooltip, open, quit, computer, log = console }) {
  const tray = new Tray(image)
  let disposed = false
  let entries = []
  let computerKey = '[]'
  const relabel = () => {
    tray.setToolTip(tooltip)
    const rows = entries.map(entry => ({
      label: entry.label,
      click: () => { computer?.onAction('stop', entry.botId ?? null) },
    }))
    if (entries.length > 1) rows.push({
      label: computer?.stopAll?.() ?? 'Stop all', click: () => { computer?.onAction('stopall', null) },
    })
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: open.label, click: () => { open.run() } },
      ...(rows.length > 0 ? [{ type: 'separator' }, ...rows] : []),
      { type: 'separator' },
      { label: quit.label, click: () => { quit.run() } },
    ]))
  }
  // macOS opens the menu of the icon instead of a click of its own; there the menu is the
  // way back to the window.
  if (platform !== 'darwin') tray.on('click', () => { open.run() })
  relabel()
  return {
    tray,
    relabel,
    /** The same entries the floating indicator shows, while any Bot is on the computer. */
    setComputer(next) {
      const filtered = Array.isArray(next) ? next.filter(entry => entry && typeof entry.label === 'string') : []
      const nextKey = JSON.stringify(filtered.map(entry => [entry.label, entry.botId ?? null]))
      if (nextKey === computerKey) return
      computerKey = nextKey
      entries = filtered
      if (!disposed) relabel()
    },
    /** The mark for the team's state now. */
    setImage(image) {
      if (!disposed) tray.setImage(image)
    },
    /** Take the icon away; the app leaves no dead icon behind. */
    dispose() {
      if (disposed) return
      disposed = true
      try { tray.destroy() } catch (error) { log.warn(`DS Bot: the tray icon did not go away: ${error instanceof Error ? error.message : String(error)}`) }
    },
  }
}
