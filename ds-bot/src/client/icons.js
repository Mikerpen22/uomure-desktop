// Modified for uomure: every icon is drawn from uomure's ink set (ink-icon-art.js), in one hand
// and one stroke weight, at the size it had before.
import { createElement as h } from 'react'
import { INK_ICON_BOX, INK_ICON_WIDTH, INK_ICONS } from './ink-icon-art.js'

const inkParts = name => [
  ...INK_ICONS[name].strokes.map((d, index) => h('path', { key: index, d })),
  ...INK_ICONS[name].dots.map(([cx, cy, r], index) => h('circle', { key: `dot-${index}`, cx, cy, r, fill: 'currentColor', stroke: 'none' })),
]
export const inkSvg = (size, children, props) => h('svg', {
  width: size, height: size, viewBox: `0 0 ${INK_ICON_BOX} ${INK_ICON_BOX}`, fill: 'none', stroke: 'currentColor', strokeWidth: INK_ICON_WIDTH,
  strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, ...props,
}, children)
/** An icon from the ink set, drawn at `size` unless the caller names another. */
export const inkIcon = (name, size = 16) => function InkIcon(props) {
  return inkSvg(props?.size ?? size, inkParts(name), props?.className ? { className: props.className } : undefined)
}

export const PlusIcon = inkIcon('plus', 18)
export const SearchIcon = inkIcon('search')
export const SidebarIcon = inkIcon('sidebar')
export const PeopleIcon = inkIcon('people', 15)
export const ArrowUpIcon = inkIcon('arrow-up')
export const StopIcon = inkIcon('stop', 14)
export const MicIcon = inkIcon('mic')
// The voice-chat glyph: five bars of a level meter.
export const WaveIcon = inkIcon('wave')

export const ShareIcon = inkIcon('share')
export const CloseIcon = inkIcon('close')

export const ChevronLeftIcon = inkIcon('chevron-left')
export const ChevronRightIcon = inkIcon('chevron-right', 14)
export const ChevronDownIcon = inkIcon('chevron-down', 14)
export const ChevronUpIcon = inkIcon('chevron-up', 14)

// The cloud with a down arrow; `done` swaps the arrow for a check. The arrow is its own group so
// it can move while an update installs.
export function CloudDownloadIcon({ done = false }) {
  return inkSvg(16, [
    ...inkParts('cloud'),
    done ? h('g', { key: 'mark' }, inkParts('cloud-check')) : h('g', { key: 'mark', className: 'bt-cloud-arrow' }, inkParts('cloud-arrow')),
  ])
}
export const SmileIcon = inkIcon('smile', 15)
export const ReplyIcon = inkIcon('reply', 15)
export const DotsIcon = inkIcon('more', 15)
export const CheckIcon = inkIcon('check', 15)
export const GlobeIcon = inkIcon('globe', 15)
// Six dots: a handle that drags a row to a new place.
export const GripIcon = inkIcon('grip', 15)
// Two arrows chasing round: ask again for what is there now.
export const RefreshIcon = inkIcon('refresh', 15)
export const MoveIcon = inkIcon('move', 15)
export const ArrowDownIcon = inkIcon('arrow-down', 15)
export const DownloadIcon = inkIcon('download', 15)
export const GaugeIcon = inkIcon('gauge', 15)
export const PhoneIcon = inkIcon('phone', 15)
export const PlugIcon = inkIcon('plug', 15)
export const CalendarIcon = inkIcon('calendar', 15)
export const ConnectorIcon = inkIcon('connector', 15)
export const SwitchIcon = inkIcon('switch', 15)
export const SignOutIcon = inkIcon('sign-out', 15)
export const SignInIcon = inkIcon('sign-in', 15)
export const PaperclipIcon = inkIcon('paperclip', 15)
// A few text lines: the card that holds a pasted text.
export const TextIcon = inkIcon('text', 15)
export const ClockIcon = inkIcon('clock', 15)
export const GearIcon = inkIcon('settings', 15)
export const PinIcon = inkIcon('pin', 15)
// The mark beside a pinned chat's name: a pushpin, head up and to the right.
export const PinMarkIcon = inkIcon('pin-mark', 12)
export const UnreadIcon = inkIcon('unread', 15)
export const PencilIcon = inkIcon('pencil', 15)
export const DiffIcon = inkIcon('diff', 15)
export const FileIcon = inkIcon('file', 15)
export const ImageIcon = inkIcon('image', 15)
export const ListCheckIcon = inkIcon('list-check', 15)
export const CodeIcon = inkIcon('code', 15)
export const InfoIcon = inkIcon('info', 15)
export const ShieldIcon = inkIcon('shield-check', 15)
export const StarLineIcon = inkIcon('star', 15)
export const CopyIcon = inkIcon('copy', 15)
export const EyeIcon = inkIcon('eye', 15)
export const HideIcon = inkIcon('hide', 15)
export const ThumbUpIcon = inkIcon('thumb-up', 15)
export const ThumbDownIcon = inkIcon('thumb-down', 15)
export const PauseIcon = inkIcon('pause', 15)
export const ResumeIcon = inkIcon('play', 15)
export const TrashIcon = inkIcon('trash', 15)
export const DuplicateIcon = inkIcon('duplicate', 15)
// For the desktop window, in place of DSH's settings icons (app/ui/src/primitives.js):
// a head and shoulders; a box with its lid; a stack of three cards; a ring with a gap.
export const PersonIcon = inkIcon('person', 15)
export const ArchiveIcon = inkIcon('archive', 15)
export const StackIcon = inkIcon('stack', 15)
export const SpinnerIcon = inkIcon('spinner', 15)
export const SlidersIcon = inkIcon('sliders', 15)
// A notebook with a ribbon: what a Bot remembers.
export const MemoryIcon = inkIcon('memory', 15)
// A command prompt in a window: the `>` caret and the cursor's `_`.
export const TerminalIcon = inkIcon('terminal', 15)
export const FolderIcon = inkIcon('folder', 15)
export const MonitorIcon = inkIcon('monitor', 15)
// One speech bubble with two text lines: a side chat.
export const SideIcon = inkIcon('side', 15)
// An arrow stuck in a target: a group's goal.
export const GoalIcon = inkIcon('goal', 15)
// Defined here, after the icons: SettingsDialog only reads them at render time.
// Two speech bubbles, the back one peeking out: a group chat.
export const ChatsIcon = inkIcon('chats', 15)
export const ApiIcon = inkIcon('code', 15)
// A phone with a speech bubble: an IM chat app talking to a Bot.
export const ImIcon = inkIcon('im', 15)
// Stacked lines with a running start: queued messages.
export const QueueIcon = inkIcon('queue', 15)
// Stacked layers: batch model assignment across Bots.
export const LayersIcon = inkIcon('layers', 15)
// Modular tiles with a rotated accent block: shared capabilities (distinct from MCP plug).
export const BlocksIcon = inkIcon('blocks', 15)
// Paper plane: external IM channels (distinct from group chat bubbles and Phone).
export const SendIcon = inkIcon('send', 15)
// Compass: Settings guide / overview.
export const CompassIcon = inkIcon('compass', 15)
// Swatch palette: Appearance settings (distinct from theme sliders and blocks).
export const PaletteIcon = inkIcon('palette', 15)
// Keyboard outline with key rows: Keyboard shortcuts settings.
export const KeyboardIcon = inkIcon('keyboard', 15)
// Puzzle piece: built-in plugins fallback (distinct from model sliders).
export const PuzzleIcon = inkIcon('puzzle', 15)
export const SETTINGS_ICONS = { guide: CompassIcon, general: GearIcon, appearance: PaletteIcon, bots: PeopleIcon, groups: ChatsIcon, im: SendIcon, usage: GaugeIcon }
export const OverviewIcon = inkIcon('overview')
