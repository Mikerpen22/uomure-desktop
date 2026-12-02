# Spacing and corners

uomure desktop uses one spacing scale and one corner scale for every main surface. Both are CSS variables defined once, in `ds-bot/src/client/styles.js`. The start window loads none of ds-bot's style sheets, so `app/src/start/start.css` repeats the two corners it uses, and `app/test/layout-scale.test.mjs` keeps that copy equal to the original.

## Spacing

| Token | Value | Use |
| :--- | :--- | :--- |
| `--bt-space-1` | 4px | Tight cases: gaps between rows in a list, a menu's inner padding, a count after avatars. |
| `--bt-space-2` | 8px | The base step: gaps inside a row, and the gap between footer buttons. |
| `--bt-space-3` | 12px | Padding inside a small card, such as an approval card. |
| `--bt-space-4` | 16px | A pane's edge. |
| `--bt-space-5` | 24px | A settings page's edges and the gaps between its sections. |
| `--bt-space-6` | 32px | Reserved for separating large groups. |
| `--bt-inset` | `--bt-space-4` | Every pane's edge, the same on the left and the right: the sidebar rows, the chat column, the composer and the details drawer. |

The scale runs on multiples of 8, the grid macOS uses, with 4 for tight cases. A single inset for every pane means each edge lines up with the edges around it.

## Corners

| Token | Value | Use |
| :--- | :--- | :--- |
| `--bt-radius-pill` | 999px | Controls: tags, segmented controls, small buttons. They read as one family of buttons. |
| `--bt-radius-field` | 12px | Rows and inputs: sidebar rows, text fields, menu items, settings navigation. |
| `--bt-radius-card` | 16px | Cards and popovers: bubbles, approval cards, menus, toasts, settings cards. |
| `--bt-radius-sheet` | 24px | Dialogs: settings, memory and rename. |

macOS 26 rounds its own windows and sheets more than earlier versions did, and fewer, larger steps keep corners from looking accidental. The px corners are multiplied by the appearance's `--bt-r`, as `scaleCss` already does for the px corners it rewrites, so the Appearance "corners" setting still applies to them.

### Nesting

An element nested inside another, at some inset, takes the outer corner less that inset. Its curve then runs parallel to the outer one.

- A settings sheet is 24, and its navigation items sit 12 in, so they are 12: field.
- A menu is 16, and its items sit 4 in, so they are 12: field.
- The composer is 22, and its 14 px round buttons sit 8 in: 14 + 8 = 22.

## Group avatar

A group's avatar has two layouts. A 2×2 grid shrank each character to a quarter of the frame, so neither uses one. In both, each face after the first cuts a ring out of itself around the face before it, so the leading face, usually the admin, stays whole and the overlap reads on any background.

- **Fit**, the default, fills the same `size` × `size` square as a single Bot's mark, so it drops into any slot and a group's name lines up with the Bots' names beside it. It shows two members' characters, each 0.6 of the square's side, overlapped so the pair spans the square and the second keeps its eyes clear of the ring, and no count. The sidebar, the collapsed rail, Group settings, the thinking row, the voice screen, the palettes, the section menu, the inbox's rows and the Group chats list use it.
- **Row** (`row: true`) lines up to three characters and a count of the rest, such as `+2`, at its natural width. A face fills the frame's height up to 24 px and two thirds of it above that. Only places where nothing lines up beside it use it: the header pill, a group named inline in the chat, the inbox's filter pills and the scheduled-task headings.
