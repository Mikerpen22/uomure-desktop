# Files modified from DS Bot

uomure desktop is a fork of [DS Bot](https://github.com/Fei-Craft/DS-Bot) (Apache-2.0). Every upstream file that this fork changes is listed here with the reason. Where the file format allows comments, the file also starts with a `Modified for uomure` line.

## M0, fork hygiene

### App identity and branding

| File | Change |
| :--- | :--- |
| `app/package.json` | Product name, description, homepage and Linux desktop entry name are uomure's. |
| `app/electron-builder.yml` | App id `app.uomure.desktop`, product, copyright, artifact and executable names; no inherited installer GUID or deb replacement of upstream's package; `publish: null`. |
| `app/src/legacy.mjs` | Product name and app id constants are uomure's. |
| `app/src/main.mjs` | The main window title is uomure; update checks run only against an explicit `DS_BOT_UPDATE_URL` feed. |
| `app/src/start-window.mjs` | The start window title, its details text and the saved log file name say uomure. |
| `app/src/background-notice.mjs` | The tray notice dialog title is uomure. |
| `app/src/shell.mjs` | Tray tooltip, menu and dialog text name uomure in every locale. |
| `app/src/window-bounds.mjs` | Window titles allowed through end in uomure. |
| `app/src/first-run.mjs` | Default data and workspace folders are `~/.uomure` and `~/uomure`, so an installed DS Bot's data is never shared. |
| `app/src/place.mjs` | The folder layer the app adds inside a chosen place is named uomure. |
| `app/src/start/text.mjs` | The start window copy names uomure in every locale. |
| `app/src/start/start.html` | Window title, and the generated mascot block is uomure's fish. |
| `app/src/start/start.css` | The fish's tail pivot and its light and dark colors. |
| `app/ui/index.html` | The team window title is uomure. |
| `app/ui/src/window-title.js` | Window titles end in uomure. |
| `ds-bot/src/client/branding.js` | The page title is uomure. |
| `ds-bot/src/client/about.js` | The About page names uomure. |
| `ds-bot/src/client/sidebar.js` | The sidebar brand names uomure. |
| `ds-bot/src/client/notify.js` | A notification with no title names uomure. |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

### Icons and mascot

| File | Change |
| :--- | :--- |
| `app/scripts/icon.mjs` | Draws the app icon and tray marks from `app/assets/fish.svg` instead of the whale. |
| `app/scripts/start-assets.mjs` | Draws the start page mascot from `app/assets/fish.svg` instead of the whale. |
| `app/assets/icon.svg`, `icon.png`, `icon.ico`, `icons/*.png`, `tray.ico`, `tray.png`, `trayTemplate.png`, `trayTemplate@2x.png` | Regenerated with `npm run icon` from the fish. |

### Telemetry

| File | Change |
| :--- | :--- |
| `ds-bot/src/host/telemetry.js` | No default endpoint or privacy URL; with no endpoint, telemetry reports itself disabled and never asks for consent or sends. |

### Updates and packaging

| File | Change |
| :--- | :--- |
| `app/scripts/check-packed.mjs` | Renamed packed executables; a packed app must carry no `app-update.yml`. |
| `app/scripts/release-notes.mjs` | Package names follow the `uomure-*` artifact name. |

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/telemetry.test.js` | New test: with default settings no telemetry request is made. |
| `ds-bot/test/about.test.js`, `branding.test.js`, `notify.test.js` | Expect the uomure name. |
| `app/test/package.test.mjs` | Packages carry no update feed, instead of upstream's GitHub feed. |
| `app/test/main-update.test.mjs`, `main-fail-update.test.mjs`, `main-auto-update.test.mjs` | Set an explicit update feed, which update checks now need. |
| `app/test/legacy-identity.test.mjs` | uomure's name; the installer GUID comes from uomure's app id. |
| `app/test/locale-and-title.test.mjs`, `main-window-bounds.test.mjs`, `main.test.mjs`, `start-page.test.mjs`, `start-window.test.mjs` | Expect the uomure name. |
| `app/test/first-run.test.mjs`, `place.test.mjs`, `main-location-recovery.test.mjs`, `main-import.test.mjs` | Expect uomure's default folders. |
| `app/test/release-notes.test.mjs` | Expect `uomure-*` package names. |

### Licence

| File | Change |
| :--- | :--- |
| `NOTICE` | A section recording this fork. The upstream text is unchanged. |

## M0.5, no DS Bot branding

Apache-2.0 grants no trademark rights, so nothing a user sees carries DS Bot's name or whale, except the About page's credit line.

### Chief's fish

| File | Change |
| :--- | :--- |
| `ds-bot/src/client/mark.js` | A mark with the Main Bot's `whale` shape draws uomure's 2D fish, whose eye follows the mark's state, with no live 3D layer and nothing to poke. Other characters are unchanged. |
| `ds-bot/src/client/characters.js` | `flatShapeOf` gives the fish's silhouette for the whale; @mention masks use it. The traced CHARACTERS table and the 3D models are unchanged. |
| `ds-bot/src/client/bot-settings.js` | The picker's whale slot has the fish's selection ring and the name Fish. |
| `ds-bot/src/client/styles.js` | The fish's blue wash is lighter on dark themes. |
| `app/src/start/whale.js`, `start.html`, `start.css` | A click on the start window's fish squashes it and shows the ^ ^ eyes; the water spout, its drops and their styles are gone. |

### Name

| File | Change |
| :--- | :--- |
| `ds-bot/src/client/locales/zh.js`, `ja.js`, `ko.js`, `es.js`, `fr.js`, `de.js` | Every string that named DS Bot names uomure (Korean particles and German compounds follow the new name); the GitHub star strings are gone; new strings for the credit line and the Fish character. |
| `ds-bot/src/client/about.js` | The About page credits DS Bot (Fei2411 and contributors, Apache-2.0, linked to the licence) and has no GitHub star button or star count. |
| `ds-bot/src/client/api-page.js`, `cells.js`, `chatgpt-settings.js`, `connectors.js`, `cookie-import-ui.js`, `details-drawer.js`, `diagnostics.js`, `feedback.js`, `notifications.js`, `phone-page.js`, `plugins-page.js`, `privacy-page.js`, `providers-page.js`, `schedules.js`, `secret-card.js`, `settings.js`, `settings-palette.js`, `settings-tour.js`, `side-model.js`, `sidebar.js` | User-visible text names uomure. |
| `ds-bot/src/host/btw.js`, `deepseek-services.js`, `models.js`, `parts.js`, `providers.js`, `roster.js`, `session-controls.js`, `channel.js`, `ds-bot/src/shared/appearance.js` | Errors and sender names the client shows (and translates) name uomure. |
| `app/ui/src/engine-settings.js` | The core bundle's title and the read-only notice name uomure. |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

### No star count

| File | Change |
| :--- | :--- |
| `ds-bot/src/host/update.js` | No GitHub API request for the star count. |
| `ds-bot/src/host/channel.js`, `ds-bot/src/shared/remote-endpoints.js`, `ds-bot/src/client/team-core/actions.js` | No `repo-stars` endpoint or action. |

### Web app

| File | Change |
| :--- | :--- |
| `ds-bot/src/host/branding.js` | The Web page title, home-screen title and install manifest name uomure. |
| `ds-bot/assets/pwa/*` | The install icons are the fish, written by `npm run icon` in `app`. |
| `app/scripts/icon.mjs` | Also writes the Web app's install icons into `ds-bot/assets/pwa`. |

### Checks

| File | Change |
| :--- | :--- |
| `ds-bot/scripts/style-debt.mjs` | The generated fish art, like the generated character art, may hold the avatar engine's colors. |
| `.github/workflows/test.yml`, `release.yml`, `nightly-release.yml` | The phone app's path filter covers `fish-mark.js` and `fish-art.js`, which `characters.js` imports. |

### Data

| File | Change |
| :--- | :--- |
| `app/src/legacy.mjs` | uomure always uses its own shell data folder; an installed DeepSeek Bot's folder is never reused, and the app never takes its name. |

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/bot-mark.test.js` | New test: the whale shape draws the 2D fish, its eye follows the state, it cannot be poked, and masks and the picker use the fish. |
| `ds-bot/test/perf-client.test.js` | The live-layer test uses the star, since the whale no longer has a live layer. |
| `ds-bot/test/update.test.js` | No star-count test. |
| `ds-bot/test/branding.test.js` | Expect uomure's Web title and manifest. |
| `ds-bot/test/agent-preset-client.test.js`, `app-ready.test.js`, `approval-always.test.js`, `browser/settings-layout.test.js`, `btw.test.js`, `i18n.test.js`, `mobile.test.js`, `plugins-page.test.js`, `schedules-ui.test.js`, `settings-redesign.test.js`, `settings-shell.test.js`, `side.test.js`, `turn-error.test.js` | Expect the uomure name in the strings they check. |
| `app/test/legacy-identity.test.mjs`, `first-run.test.mjs` | An installed DeepSeek Bot's shell data is never reused. |
| `app/test/start-page.test.mjs` | The start page has no spout. |
| `app/test/engine-settings.test.mjs` | The core bundle's title is uomure. |
| `ds-bot/test/appearance-page.test.js`, `providers.test.js` | Expect the uomure name in the errors they check. |

## M1, observe-only sidecar

Rooms with `protocol: 'uomure'` send their lines to the uomure sidecar, and the room's details show what the protocol would send. DS Bot's prompts, wake rules and approvals are unchanged.

### Hooks into DS Bot

| File | Change |
| :--- | :--- |
| `ds-bot/index.js` | Installs `host/uomure` as the last module. |
| `ds-bot/src/host/groups.js` | `roomPrompt` tells `host/uomure` which room lines it gave a member (one line). |
| `ds-bot/src/host/channel.js` | `uomure-*` endpoints go to `host/uomure` (one line). |
| `ds-bot/src/client/details-drawer.js` | A group's details show the uomure panel (one element). |
| `app/electron-builder.yml` | The sidecar's Python files are unpacked from the asar, so the bundled Python can read them. |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

### Product fixes

| File | Change |
| :--- | :--- |
| `ds-bot/src/client/about.js` | Source code links to uomure-desktop. |
| `ds-bot/src/host/diagnostics.js` | Problem reports (Report a problem, the issue tool) go to uomure-desktop's issues. |
| `ds-bot/src/host/prompt.js`, `memory-copy.js`, `tools.js` | Text the models read names uomure, so Bots do not call themselves DS Bot. |
| `ds-bot/src/client/model-menu.js` | Chief's first-run picker also offers the local Claude Code CLI when it is installed, and DS Bot's Anthropic provider when the Host has `ANTHROPIC_API_KEY`. The Bot keeps the permission preset it would get anyway; nothing turns on full access. |

### Added for uomure

| File | Purpose |
| :--- | :--- |
| `ds-bot/src/host/uomure/index.js` | Maps room lines to protocol events, keeps each uomure room in step with the sidecar, and answers `uomure-room`, `uomure-set` and `uomure-anthropic`. |
| `ds-bot/src/host/uomure/sidecar.js` | Starts the sidecar, restarts it with backoff, and reports `live`, `paused` or `refused`; calls fail closed while it is not live. |
| `ds-bot/src/host/uomure/python.js` | Finds the app's bundled CPython, else a `python3` of 3.11 or newer in development. |
| `ds-bot/src/host/uomure/python/sidecar.py` | The JSON-lines sidecar: guard and per-install secret in the parent, F1 in a child per room. |
| `ds-bot/src/host/uomure/python/uomure_v2/*.py`, `protocols/F1_frozen.py`, `protocols/F1_frozen.sha256` | The protocol, copied unchanged from the uomure research code. |
| `ds-bot/src/host/uomure/python/README.md`, `LICENSE` | What each vendored file is, F1's sha256, and the Apache-2.0 note. |
| `ds-bot/src/client/uomure-panel.js` | The uomure switch and panel in a group's details. |
| `ds-bot/test/uomure-sidecar.test.js`, `uomure-observe.test.js`, `uomure-python.test.js`, `ds-bot/test/uomure/test_sidecar.py` | Supervisor, forwarding and sidecar tests. |

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/diagnostics.test.js`, `connectors.test.js`, `view-reply.test.js` | Expect uomure-desktop's issues. The capped-link test uses a nine-character shorter title, as uomure's issue address is nine characters longer. |
| `ds-bot/test/prompt.test.js`, `capabilities.test.js` | Expect the uomure name in the text models read. |
| `ds-bot/test/install.test.js` | `host/uomure` installs last, with the effect that stops its sidecar. |

## M2, commits

In uomure rooms, a member's irreversible actions go through `request_commit`: the guard and F1 commit it, keep it out with a reason, or hold it above the member's limit for a person, whose answer becomes a stamp the protocol records. Other rooms and private chats never see the tool.

### Hooks into DS Bot

| File | Change |
| :--- | :--- |
| `ds-bot/src/host/tools.js` | `hiddenTeamToolsFor` and the tool scope key ask `host/uomure`, which hides `request_commit` outside uomure rooms (one line each). |
| `ds-bot/src/host/constants.js` | `TEAM_TOOLS` lists `request_commit`. |
| `ds-bot/src/host/approval-review.js` | A held uomure commit is never sent to the review model; it is always a person's decision (one line). |
| `ds-bot/src/client/member-status.js` | `ApprovalCard` shows a held uomure commit with uomure's card; every other approval keeps DS Bot's card. |
| `ds-bot/src/host/groups.js` | Back to upstream: M1's `roomPrompt` hook fed only the panel's token comparison, which M2 removes. |
| `ds-bot/dev/mock-llm.mjs` | In a group, `commit TOPIC AMOUNT SUMMARY` makes a member that is offered `request_commit` call it, and the member says what it answered. |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

### Added for uomure

| File | Purpose |
| :--- | :--- |
| `ds-bot/src/host/uomure/gate.js` | `request_commit`'s arguments and their checks, the request and stamp events, and the sentences the Bot, the approval card and the panel read. |
| `ds-bot/src/host/uomure/index.js` | Registers `request_commit`, runs each request through the sidecar, turns a held one into a DS Bot approval and its answer into a stamp, keeps each room's roles, limits and commit records, replays them after a restart, and answers `uomure-limits`. The panel's token comparison is gone. |
| `ds-bot/src/host/uomure/python/sidecar.py` | `commit`, `decide` and `replay`, and the gate's outcome per request, which the digest's headline counts. |
| `ds-bot/src/client/uomure-commit-card.js` | The approval card for a held commit: who asks, the summary, the amount, why it was held, Deny and Approve. |
| `ds-bot/src/client/uomure-panel.js` | The panel shows what was committed, kept out and is waiting, and each member's role and limit. |
| `ds-bot/test/uomure-gate.test.js` | Argument checks, each gate outcome against the real sidecar, approving and denying, paused, restart, settings, and rooms without uomure. |

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/agents.test.js` | A Bot's private chat is not offered `request_commit`. |
| `ds-bot/test/install.test.js` | `read_browser` is the last DS Bot tool; `host/uomure` installs after it. |
| `ds-bot/test/uomure-observe.test.js`, `ds-bot/test/uomure/test_sidecar.py` | No token comparison; the sidecar's gate methods. |

## M3a, what members read and who wakes

In uomure rooms the protocol decides what each member reads: its compiled context (220 tokens, the benchmark's budget) replaces DS Bot's transcript, and earlier room turns in a member's Session are stubbed in each model request. A person's message wakes the members the protocol schedules, unless it names members, who are then the ones woken. Rows that claim another sender are sent as that sender's unsigned events and dropped. Without the sidecar a uomure room waits instead of running on the transcript. Other rooms are unchanged.

### Hooks into DS Bot

| File | Change |
| :--- | :--- |
| `ds-bot/src/host/groups.js` | `roomPrompt` takes an optional room part that replaces the transcript blocks; a member's turn in a uomure room gets its prompt from `host/uomure`; a round in a uomure room waits for the protocol before it decides who wakes; a person's message without names wakes whom `host/uomure` says (two places). |
| `ds-bot/src/host/resume.js` | The startup reconciler lets `host/uomure` close withdrawn commit approvals before its own orphan cleanup (one line). |
| `ds-bot/dev/mock-llm.mjs` | Members read uomure's compiled context like DS Bot's round block; `(test forgery)` makes the admin write a forged `User:` row. |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

### Added for uomure

| File | Purpose |
| :--- | :--- |
| `ds-bot/src/host/uomure/context.js` | Room lines as protocol events (a person's line is a directive; a row claiming another sender is that sender's unsigned event; one event per rendered row), the benchmark's token count, and the request rewrite that stubs earlier room turns and counts both token figures. |
| `ds-bot/src/host/uomure/waits.js` | Closes approval waits of commit requests withdrawn at restart. |
| `ds-bot/src/host/uomure/index.js` | Compiles each member's context, keeps the protocol's schedule, waits for the sidecar, rewrites members' model requests once a uomure room is in use (as the first `llm/stream` listener), and shows the token figures and dropped rows. |
| `ds-bot/src/host/uomure/python/sidecar.py` | A room's protocol worker is reset and its recorded operations replayed once it holds more than 512 states. |
| `ds-bot/src/client/uomure-panel.js` | Each member's room context with and without uomure, and the dropped rows. |
| `ds-bot/test/uomure-context.test.js` | Events and claims, the request rewrite, withdrawn approvals, the forgery in a plain room and in a uomure room, who wakes, the token figure, and the paused room, against the real sidecar. |

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/uomure-observe.test.js` | Events now carry the person's lines as directives, with the speaker in the payload. |
| `ds-bot/test/uomure/test_sidecar.py` | Reset and replay give the same adjudication, context and digest. |

## M3b, who sees what

In uomure rooms members read each other's work but not each other's chatter: a member's result (its answer to a call or delegation) reaches the protocol as an artifact and its explicit call or invite as a claim, the two non-commit kinds F1 shows members while a person's directive is in the room, and everything else it says is an acknowledgement, which F1 folds. A person can send a message to some departments only (the roles members hold); it reaches only members in them, in the compiled context, in `read_group_chat` and in who wakes, and the person's chat shows it with a lock naming them. `read_group_chat` renders each message under its real author and leaves out rows claiming another sender. The panel's lens shows what a member read on its latest turn and what was kept out. A room the sidecar syncs again gets its whole recorded history. A member's text that quotes a scoped event id loses the department, so it never puts a hidden id into what others read; a department no member holds any more keeps a message from everyone rather than opening it to everyone. `npm run uomure:parity` drives the three S4 enterprise scenarios through the sidecar as the Host starts it and matches bench_v2's recorded F1 runs exactly.

### Hooks into DS Bot

| File | Change |
| :--- | :--- |
| `ds-bot/src/host/groups.js` | A person's line takes the departments `host/uomure` gives it onto its record (`appendLine`); who a person's message wakes is decided by `host/uomure` with the message, also when it joins a running round (four places); `read_group_chat` in a uomure room reads through `host/uomure`; a round's row for a person's line carries its departments (`rowOf`). One line each. |
| `ds-bot/src/client/index.js` | The composer has uomure's department selector (one slot). |
| `ds-bot/src/host/memory-review.js` | A message sent to some departments, and the replies to it, stay out of the group's memory, which every member reads (one line). |
| `app/ui/src/composer-area.js` | The desktop window's composer has the department selector beside the "+". |
| `app/ui/src/session-chat.js` | The desktop window shows the lock on a person's message sent to some departments. |
| `ds-bot/src/client/user-message.js` | A person's message sent to some departments shows uomure's lock. |
| `ds-bot/src/client/cells.js` | A room's message sent to some departments, and a round's row for one, show the lock. |
| `ds-bot/src/client/details-drawer.js` | "Who answers" says uomure decides in a uomure room. |
| `ds-bot/dev/mock-llm.mjs` | In a uomure room: `ask NAME: GOAL` makes the admin delegate and the one asked answer with a result, `what do you see` makes members list the lines uomure gave them, and anything else gets "Noted.". |
| `ds-bot/package.json` | `npm run uomure:parity`. |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

### Added for uomure

| File | Purpose |
| :--- | :--- |
| `ds-bot/src/host/uomure/context.js` | A member's line is an artifact, a claim or an acknowledgement by its route, with a one-line summary; a person's line sent to some departments is one event per department, under an id that never sits inside another. |
| `ds-bot/src/host/uomure/index.js` | Keeps the departments each message was sent to from when it reached the room's Session, wakes only members who can read a message, answers `uomure-audience`, syncs a room from its whole recorded history, keeps each member's latest compiled context for the lens, and exports how the Host starts the sidecar. |
| `ds-bot/src/host/uomure/reading.js` | `read_group_chat` for uomure rooms: one row per message under its real author, forged rows left out, private messages only for their departments. |
| `ds-bot/src/host/uomure/lens.js` | The lens's sentences. |
| `ds-bot/src/host/uomure/python/sidecar.py` | Agents take topics; `compile_context` also returns the event ids it included, what was kept out (outside scope, unsigned, kept-out commits, folded acknowledgements) and who sent each. |
| `ds-bot/src/client/uomure-audience.js` | The department selector, the lock, and the "Who answers" text. |
| `ds-bot/src/client/uomure-panel.js` | A member's name opens its lens; the token figures move into it. |
| `ds-bot/scripts/uomure-parity.mjs` | The parity run. |
| `ds-bot/test/fixtures/uomure-parity/*` | The S4 scenarios and bench_v2's recorded F1 results, the script that exported them, and where they came from. |
| `ds-bot/test/uomure-visibility.test.js`, `uomure-parity.test.js`, `uomure-host.js` | Event kinds and departments, the lens, results versus chatter, a private message, structural `read_group_chat`, the full resync, and parity, against the real sidecar; the Host test harness the uomure tests share. |

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/uomure-context.test.js` | A member's plain line is an acknowledgement; the Host harness moves to `uomure-host.js`. |
| `ds-bot/test/uomure-observe.test.js`, `uomure-gate.test.js` | Members' plain lines are acknowledgements; the panel's members carry a lens. |
| `ds-bot/test/uomure/test_sidecar.py` | Scoped lines, the kept-out breakdown, and topics. |
| `ds-bot/test/memory-security.test.js` | A message sent to some departments, and the reply to it, stay out of the group memory review. |

## Avatars, uomure's cast

Every Bot is drawn as a creature of uomure's hand-inked ink + wash cast instead of a DS Bot character: one 2D drawing per creature with no live 3D layer, its eyes showing what the Bot is doing, and its own wash as the only color. Stored looks are unchanged: each DS Bot shape id is drawn as one creature (`SHAPE_CREATURES` in `cast.js`), so saved teams keep who they are, and new Bots store the creature's own id.

### Hooks into DS Bot

| File | Change |
| :--- | :--- |
| `ds-bot/src/client/characters.js` | `lookOf` keeps a stored creature id, and a Bot with no stored look takes the creature its title or name calls for before the one its id gives; `hasShape` knows the creatures; `flatShapeOf` and `maskOf` use the creature's silhouette. The traced CHARACTERS table and the 3D models are unchanged. |
| `ds-bot/src/client/mark.js` | Every mark that is not a photo draws its creature from `cast.js`, in the wobble its Bot id picks, with the eyes for its state; only photos keep the live layer. A live mark at rest closes its eyes once nobody has touched the window for a while. A Bot's title and name redraw its mark. |
| `ds-bot/src/client/bot-settings.js` | The picker offers the fifteen creatures by name and selects the one a stored DS Bot shape is drawn as; the color swatches are gone, since a creature wears its own wash. |
| `ds-bot/src/client/create-bot.js` | Until the user picks a look, a new Bot's name chooses its creature (Finance is a daruma, Legal a scroll), else a fixed one its name picks; Shuffle picks among the cast. |
| `ds-bot/src/client/index.js`, `app/ui/src/app.js` | @mentions of a Bot show its creature's silhouette in the text's ink, not in a DS Bot color. |
| `ds-bot/src/client/styles.js` | The wash's dark-theme opacity is `--bt-cast-wash`, and dozing marks swap to their asleep eyes. |
| `ds-bot/src/client/locales/zh.js`, `ja.js`, `ko.js`, `es.js`, `fr.js`, `de.js` | Names of the fourteen new creatures. The scroll is called Paper scroll, since Scroll already means scrolling there. |
| `ds-bot/scripts/style-debt.mjs` | `cast-art.js` replaces `fish-art.js` among the files that may hold the avatar engine's colors. |
| `.github/workflows/test.yml`, `release.yml`, `nightly-release.yml` | The phone app's path filter covers `cast.js` and `cast-art.js`, which `characters.js` imports. |
| `app/scripts/fish-svg.mjs` | Also writes `ds-bot/src/client/cast-art.js`, every creature but `vendor` in four wobbles, in place of `fish-art.js`. |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

### Removed

| File | Why |
| :--- | :--- |
| `ds-bot/src/client/fish-mark.js`, `ds-bot/src/client/fish-art.js` | `cast.js` and `cast-art.js` draw the fish with the rest of the cast. |

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/bot-mark.test.js` | Every shape draws its 2D creature with no live layer to poke; eyes follow the state; strokes are heavier at 32 px and below; dozing eyes; two Bots wear their own wobbles; masks and the picker use the creature. |
| `ds-bot/test/looks.test.js` | A registered shape keeps its own markup in DS Bot's table but is drawn and masked as the creature its id maps to. |
| `ds-bot/test/perf-client.test.js`, `ui-motion.test.js` | The shared-listener and pointer-following tests use photos, which are the only marks with a live layer. |
| `ds-bot/test/bot-settings.test.js` | The picker offers the fifteen creatures, has no color swatches, selects the creature a stored or aliased DS Bot shape is drawn as, and adds no button for a registered shape. |
| `app/test/engine-settings.test.mjs` | The core bundle's mark is Chief's fish (`data-shape` `uo`). |
| `ds-bot/test/cast.test.js` | New: the shape id table is total and deterministic and the whale is Chief's fish, every creature's art is complete, seedOf matches the engine's, titles and names pick their creatures, and stored looks are kept. |

## Monochrome names

A creature says who a Bot is, and in uomure color only means something (the accent for what can be pressed, green, amber and red for status). So a Bot's name is drawn in the ink of the text around it, never in its stored color, which stays saved unchanged. The uomure panel shows each member's creature.

### Hooks into DS Bot

| File | Change |
| :--- | :--- |
| `ds-bot/src/client/cells.js`, `exchange.js`, `styles.js` | A group sender's name above its message is in the secondary ink (`--bt-ink-2`), like the time beside it. |
| `ds-bot/src/client/bot-tasks.js`, `member-status.js` | The owner of a background task and the Bot on a member's status or approval card are in the primary ink, like the tool name beside them. |
| `ds-bot/src/client/goal.js` | A goal task's owner is in the ink of the sentence it starts. |
| `ds-bot/src/client/usage-page.js` | A Bot's bars, ring, heat map and row are in the ink. In the By Bot chart, whose stacked segments need telling apart, the Bots take a fixed ramp of ink strengths by rank (`BOT_SHADES`), alternating light and dark; the legend and the tooltip name them. Models keep their colors, which the user picks. |
| `ds-bot/src/client/details-drawer.js` | Passes the roster to the uomure panel (one prop). |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

### Added for uomure

| File | Change |
| :--- | :--- |
| `ds-bot/src/client/uomure-commit-card.js` | The Bot asking to commit is in the primary ink. |
| `ds-bot/src/client/uomure-panel.js` | Each member row starts with the member's creature. |
| `ds-bot/test/bot-name-ink.test.js` | New: a tool approval card and a held commit card name their Bot without the Bot's color. |

### Dark sidebar

The sidebar in dark mode needed no change: on macOS it is transparent over the window's vibrancy, which follows the app's theme. A page screenshot taken over the debugging port does not include the vibrancy, so the sidebar can look light grey there, and so can a dark theme forced by emulating `prefers-color-scheme` while macOS is light. The window itself is dark with the details drawer open or closed; this code is DS Bot's, unchanged.

## M4a, people on one shared Host

One uomure Host serves a team. The Host owner turns team mode on in Settings → Team → People, adds people (departments, a finite limit, admin), puts them in uomure channels and gives each a personal token, shown once. A teammate's app opens on a Join card, posts the token once to the uomure Gateway and keeps only the session cookie, in a partition of its own; it starts no Host. The Gateway serves the app's interface and lets each person reach only an allowlist of endpoints, for their own channels. Each person's lines carry their `personId` and name, each person is a human agent of the protocol with their departments and limit, and a member's row in a person's name is a forged line. Threads, per-person visibility, routed approvals and Today are M4b to M4d.

### Hooks into DS Bot

| File | Change |
| :--- | :--- |
| `ds-bot/src/host/channel.js` | DS Bot's request handler is also `rt.botHandle`, for the Gateway; `uomure-*` endpoints learn whether the request is remote and from which person (one line each). |
| `ds-bot/src/host/groups.js` | A round's row for a person's line names the person (`rowOf`); a round's opening line keeps its message id, as the other paths do, so the departments and the person it was sent with are found (one line each). |
| `ds-bot/src/client/settings.js` | Team has a People page (one entry, one case). |
| `ds-bot/src/client/cells.js` | A person's message in a channel names who sent it, beside the lock. |
| `ds-bot/src/client/styles.js` | The sender's name in the message's time row (`.bt-usender`). |
| `ds-bot/dev/mock-llm.mjs` | `(test forgery as NAME)` forges a `NAME:` row; a line from a speaker who is not a member Bot is a person's, like the user's. |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |
| `app/src/main.mjs` | A `join` start (`--join`, or a saved `team.json`) shows the Join card instead of choosing places and starting the engine; the team window opens on the team's address in its own partition, denies device permissions and gets `--ds-bot-team=1`; a 401 from the Gateway, or Sign Out of Team, starts the app again on the Join card; Join a Team… in the app menu. |
| `app/src/start-window.mjs` | `join` is a start kind, and the card's `join` act passes its address and token on. |
| `app/src/start/start.html`, `start.js`, `start.css`, `text.mjs` | The Join card: the team address, the personal token, why the last try failed, Join and Run on this computer, in every locale. |
| `app/src/preload.cjs` | In team mode the page gets only the bridges that draw the window (`TEAM_KEPT`). |
| `app/ui/src/team.js`, `app.js` | With no Main Bot the window opens on its first shown Bot or channel. |
| `app/ui/src/session-chat.js` | A person's message names who sent it. |

### Added for uomure

| File | Purpose |
| :--- | :--- |
| `ds-bot/src/host/uomure/people.js` | People, tokens (`uom_<id>_<secret>`, scrypt, shown once, revocable) and sessions (sha256, sliding 30 days, five per token) in `people.json`, written whole and atomically with mode 0600. |
| `ds-bot/src/host/uomure/audit.js` | `audit.jsonl`: append-only, each entry carrying the sha256 of the one before; `verifyAudit` finds the first broken link. |
| `ds-bot/src/host/uomure/team.js` | Team mode: the store, the audit log and the Gateway; channel membership (`room.uomure.people`); who sent each message; the admin endpoints `uomure-team`, `-team-set`, `-person-add`, `-person-edit`, `-person-channels`, `-token-mint`, `-token-revoke`, `-session-revoke`, which refuse remote requests. |
| `ds-bot/src/host/uomure/gateway/index.js` | The Gateway: a second loopback server with sign-in, sign-out, `/api/bot`, the feed, a channel's Session follow and the app's interface; Host and Origin checks; streams that close when their session, person or channel goes. |
| `ds-bot/src/host/uomure/gateway/allowlist.js` | The endpoints a person may call, each checked against their channels. |
| `ds-bot/src/host/uomure/gateway/view.js` | `state` as a person sees it, and which feed events reach them. |
| `ds-bot/src/host/uomure/gateway/limits.js` | Failed sign-ins per token and per Tailscale login, requests per session, sends per person. |
| `ds-bot/src/host/uomure/gateway/http.js` | The cookie (`__Host-uom_s` on https, `uom_s` on loopback), JSON bodies and replies, static files confined to the interface's folder. |
| `ds-bot/src/host/uomure/index.js` | Lines carry their person (an unknown sender is never the owner, and its events are unsigned); one human agent per person; people's names are reserved speakers; the owner stamps approvals; team mode resyncs every uomure room. |
| `ds-bot/src/host/uomure/context.js`, `reading.js`, `lens.js`, `gate.js` | A person's line is a directive under their id and name; the lens names people other than the owner; a stamp names who stamps. |
| `ds-bot/src/client/uomure-people.js` | Settings → People: team mode, the team's address, people, their channels, copy-once tokens, revoke, turn off. |
| `ds-bot/src/client/uomure-audience.js` | `sentByOf`, who sent a person's message. |
| `app/src/team-mode.mjs` | `team.json` (the address only), the partition, sign-in and sign-out at the Gateway, team addresses, device permissions. |
| `app/ui/src/first-subject.js` | What the window opens on with no Main Bot. |

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/uomure-people.test.js`, `uomure-gateway.test.js`, `uomure-team.test.js` | New: the store and the audit chain; the Gateway over HTTP (sign-in and its cookie, wrong and revoked tokens, rate limits, Host and Origin, 403 off the allowlist, the person's `state`, the feed and a follow closing); team mode on the real Host and sidecar (`personId`, agents per person, the forged `Rin:` row followed without uomure and dropped with it, an unknown sender, admin endpoints, the audit chain). |
| `ds-bot/test/uomure/test_sidecar.py` | Each person is a human agent: a forged row in their name is dropped, a department line reaches only its department, a stamp counts only from a person whose departments cover the request. |
| `ds-bot/test/install.test.js` | `host/uomure` also has the Gateway's effect. |
| `ds-bot/test/settings-redesign.test.js` | Team lists People. |
| `app/test/main-team-mode.test.mjs` | New: a joined app shows the Join card and starts no Host; the token goes to the Gateway once and is not kept; the team window's partition, arguments and permissions; team addresses. |
| `app/test/ds-bot-copy.test.mjs` | New: the app's installed copy of ds-bot is this checkout's. A stale copy is why M3b's lock went missing in the desktop window: it filed locks under an old key. |
| `app/test/start-page.test.mjs`, `start-window.test.mjs` | `join` is one of the start window's acts, on a card only. |

## Spacing and corners

One spacing scale and one corner scale for every main surface, described in `docs/uomure/LAYOUT.md`. Only spacing, corners and the group avatar changed; colors and layout are DS Bot's.

| File | Change |
| :--- | :--- |
| `ds-bot/src/client/styles.js` | Defines the scale (`--bt-space-*`, `--bt-inset`, `--bt-radius-*`). Rows, tiles, bubbles, inputs, menus, popovers, settings, segmented controls and dialogs take their corners from it. The sidebar, the drawer and settings take their insets from it. Sidebar rows sit one inset from both edges whether or not the scrollbar shows. The group avatar is a row instead of a grid. |
| `ds-bot/src/client/mark.js` | A group avatar is not a 2×2 grid. By default it fits its square with two overlapping characters; with `row` it is a short overlapping row of up to three characters and a count of the rest. |
| `ds-bot/src/client/header.js`, `cells.js`, `inbox.js`, `schedules.js`, `app/ui/src/session-chat.js` | The header pill, a group named inline in the chat, the inbox's filter pills and the scheduled-task headings show a group as a row. |
| `ds-bot/src/client/feedback.js` | The toast takes the card corner. |
| `ds-bot/src/client/member-status.js` | Member rows take the field corner. The approval card takes the card corner, and its padding comes from the scale. |
| `ds-bot/src/client/user-message.js` | Your message bubble, files and images take the card corner, and a mention takes the pill. |
| `ds-bot/src/client/inbox.js` | Inbox cards take the card corner, and reply rows take the field corner. |
| `ds-bot/src/client/model-menu.js` | The model picker's trigger takes the field corner. |
| `app/ui/src/app.css` | The chat column and the composer sit one inset from both edges. A composer that grows to several lines keeps its corner. |
| `app/src/start/start.css` | Repeats the field and card corners. Model buttons, the banner and the log take them. |
| `ds-bot/test/bot-mark.test.js` | Adds tests of the group avatar's fitted square and its row. |
| `ds-bot/test/perf-client.test.js` | The avatar comparator test covers both layouts: a fitted avatar shows two faces, a row three. |
| `ds-bot/test/settings-redesign.test.js` | A settings card takes the card corner. |
| `ds-bot/test/frontend-audit-regressions.test.js` | No longer lists `--bt-stack-size`, which belonged to the retired grid. |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

## M4b, threads and per-person visibility

A person's new message in a uomure channel starts a thread named after its line (`G<seq>`), and the thread is its protocol topic (`t:G<seq>`), so F1 pins up to three live threads in what a member reads. A reply names its thread and takes exactly that thread's departments, so it can never widen them; a member's lines belong to the thread of the turn it is answering, and a member's reply goes to the sidecar as one event per department. A room answers one thread at a time: a person's message on another thread waits for the running round instead of joining it. Each teammate sees their channels through the Gateway shaped for them: a message, a member's line, a round's row or a lens line sent to departments they are not in is a grey "Finance only" row with a lock, with no text, author, mentions or tokens, and a member's live text reaches them only on a thread they can read. A member Bot keeps what it read in its Session and can repeat it on any thread, in a late reply or through another member, so once a channel has had a line for a department a teammate is not in, every member's line after it reaches that teammate only as that department's lock row, and so do the channel's goal, its goal rows and commits, a member's preview, its live text, and every lens line but a person's own message (an approval stamp quotes a member's commit). Which departments had such a line is worked out from the channel's whole history once per run, before a teammate first reads it. Anything whose departments cannot be established is left out. A teammate's department selector lists only their own departments and the Host refuses any other, as the Gateway does. A teammate's window leaves out what only the Host owner can do. The Host owner's own window sees everything.

### Hooks into DS Bot

| File | Change |
| :--- | :--- |
| `ds-bot/src/host/groups.js` | A line's departments are found with its seq (`appendLine`); a round's row for a person's line keeps its seq (`rowOf`); a person's message on another thread neither drains into a running round (`waitingLines`, which takes the room at its two callers) nor joins one (`own`), and a round's posts on another thread go back to the room's later queue (`runRoundFrom`, two lines: the split and the requeue). One line each otherwise. |
| `ds-bot/src/host/channel.js` | `send` tells `host/uomure` which thread a message replies to (one line). |
| `ds-bot/src/host/mobile.js` | A channel's person messages carry their message id, or their seq in a round's rows, so the Gateway can find each one's departments (one field each). |
| `ds-bot/src/host/session-follow.js` | Restored to DS Bot's: the Gateway no longer serves a channel's raw Session, which carries every message whole. |
| `ds-bot/src/client/cells.js` | A hidden row, in the chat and in a round's rows, is the grey "Finance only" row (one case each). |
| `ds-bot/src/client/details-drawer.js` | A teammate's details have no gear, "+", renaming, notice prompt, empty goal, memory or Stop. |
| `ds-bot/src/client/settings.js` | A teammate's settings list only Shortcuts and About (`TEAMMATE_PAGES`). |
| `ds-bot/src/client/sidebar.js` | A teammate has no New… and no Plugins. |
| `app/ui/src/composer-area.js` | A teammate's composer has no "+". |
| `ds-bot/client.js` | Rebuilt from `ds-bot/src/client` (`npm run build`); generated. |

### Added for uomure

| File | Purpose |
| :--- | :--- |
| `ds-bot/src/host/uomure/threads.js` | Threads: where a person's and a member's lines go, a reply's departments, and which of a round's posts wait for the next round. |
| `ds-bot/src/host/uomure/sight.js` | What a person sees: `state`, `room-chat`, `group-rows`, `room-progress`, `uomure-room` and `session-mentions` shaped for them, a member's line hidden after a department-only line they are not in, and whether a member's live text reaches them. |
| `ds-bot/src/host/uomure/context.js` | A line's topic is its thread's; a member's line sent to some departments is one event per department. |
| `ds-bot/src/host/uomure/index.js` | Keeps each thread's departments, each person's own selector (`audiences`) and the departments that ever had a department-only line (`privateDepartments`, also from the whole history on a resync), places lines in threads, refuses a teammate's departments they are not in and the owner's settings, gives the lens a reader, and keeps up to 4096 messages' departments and reply threads until they are logged and who they wake is decided, so a flood of others cannot push one out first. |
| `ds-bot/src/host/uomure/lens.js` | A lens line a teammate cannot read is only its departments, and so is a member's line while members may have read a department they are not in; what was kept out is quoted only when they could read it. |
| `ds-bot/src/host/uomure/gateway/index.js`, `allowlist.js`, `view.js`, `team.js` | Every allowlisted answer goes through `sight.js`; `uomure-audience` takes only the person's departments; a channel's raw Session (`session-page`, `earlier`, the follow) is off the allowlist; a channel's preview is "Finance only" when its latest line is; a member's stream reaches a person only on a thread they can read. |
| `ds-bot/src/client/uomure-audience.js` | `UomureHidden`, the grey row; a teammate's selector lists only their departments. |
| `ds-bot/src/client/uomure-panel.js` | A hidden lens line is drawn with the lock; a teammate's panel has no switch, limits or unit. |

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/uomure-threads.test.js` | New: thread ids and topics, a message on another thread waiting for the running round, two threads pinned in what a member reads, and a reply keeping its root's departments. |
| `ds-bot/test/uomure-sight.test.js` | New: every allowlisted endpoint has a shaped view; Ken (Engineering) sees a Finance thread, and every member's line after it, only as "Finance only" in every answer, also a member's line with no thread (from before threads, or a late reply), and his channel has no goal, goal rows or commits then, even when the saved list of such departments is missing; his lens keeps only people's own messages; Rin (Finance) reads it whole and the owner sees everything; a forged Finance scope is refused at the Gateway and on the Host. |
| `ds-bot/test/uomure-host.js` | `firmOf`: an owner, Rin and Ken signed in through the real Gateway, and a channel with a Finance and an Engineering member. |
| `ds-bot/test/uomure-gateway.test.js`, `uomure-team.test.js` | The Gateway is set up with the shaping; a channel's raw Session answers 403. |
| `ds-bot/test/uomure-people.test.js` | A forged token or cookie always differs from the real one (its last base64url character could decode to the same bytes). |
| `ds-bot/test/uomure-team.test.js` | The audit log is searched for the token's whole secret, which may itself hold `_`, not the part after its last `_`. |

## M4c, a Bot's context per thread, and approvals that reach their owner

A member Bot keeps one Session per channel, so its model history holds every thread it ever answered. In a uomure channel each of its model requests is now cut to the thread it answers: only what every reader of that thread may read goes in, and every line a Bot writes goes to the thread of the turn that wrote it, named by the turn's id, never to the thread it was asked about last. Text may enter thread T, and a line written from it may go to T, only when every reader of T can read that text (`audience.js`): everyone's threads reach a Finance thread, never the reverse. A member's line the Host cannot place (no turn id, a turn whose requests read more than its thread, a line from before M4c) is sealed as in M4b; one written before the channel's first department-only line held only everyone's text and is read as placed. So Ken reads a Bot's answer to his own message, and nothing of a Finance thread reaches him or the request the Bot answers him from.

### Every way a Bot carries text between threads

Each is scoped to the thread or closed, and anything whose thread cannot be established is left out.

| Channel | How it is closed |
| :--- | :--- |
| The Session's model history | Split into segments, each opened by a message that reached the member; a request keeps the segments whose thread its own thread covers (`history.js`, from `rewriteRequest`). A segment whose thread is not known stays only when it is the latest, and then alone. A tool's result whose call went with a dropped segment goes too. |
| Compaction checkpoints and handoff notes | A message with a source that is not a room turn uomure built: its thread is not known, so it is dropped from every later request, and a request that answers it reads nothing else. |
| Memory snapshots, the memory tools, the memory review | Snapshots are messages of no known thread (above). The memory tools are not offered (below). The group memory review leaves out a teammate's department-only message and the replies after it, and every member line the Host did not place in a thread everyone reads (`memory-review.js`). |
| Workspace files, the shell, office tools, schedules and reminders, subagents and jobs, Session search, todos and DSH goals, connectors, presented files, `list_bots` | Not offered to a member in team mode, nor in a channel that has had a department-only line: a member's Session there keeps only `request_commit`, the delegation tools, `post_to_group`, `read_group_chat` and web search (`TEAM_MEMBER_TOOLS`, `keptTools`). A model that takes its tools as updates reads them from its Agent, not the request's list, so the others are restricted on the Agent (`maskClosedTools` in `tools.js`), the team tools among them are not registered, their guidance leaves the prompt, the request's list is filtered, and a guard refuses any call that gets past. `list_bots` is closed because its status line says what each Bot is working on, on any thread. |
| The protocol's compiled context | F1 compiles every thread the member may see; the turn keeps only rows whose every named event its thread's readers may read (`thread-view.js`, `eventAllowed`). |
| `read_group_chat` | Only lines the thread of the member's live request in that channel may hold, and only from its own Session there; from its own chat or another channel, only lines for everyone (`reading.js`). |
| Late replies and tool posts | Every member line carries its turn id (`turn`); it is placed only when each of the member's requests since that turn began read what the turn's thread may hold (`threads.js`). Steering a busy member onto another thread therefore seals the earlier turn's late lines. A `delegate_work` call carries the calling turn's id, which places it only when the calling Session is the member's own in that channel; a `post_to_group` from outside the channel carries none and is sealed. |
| A person's message across a restart | The departments its sender's selector showed when it reached the channel's Session are kept with the channel (`arrivals`), so a restart before it is logged does not send it to whatever the selector shows by then. |
| Results and calls between Bots | A call or result is a member line, placed like any other; a round answers the thread of the lines it opened with (`opening`), never an older line from its start, and a member's post on another known thread waits for the next round (`split`). An `answer_work` reply reaches the worker as a message of no known thread, so what the worker writes from it is sealed. |
| The room goal | Written by the admin member, so it leaves members' turns once the channel has had a department-only line (`hidesGoal`); its rows stay sealed for teammates as in M4b. |
| Commits and approval stamps | A record carries the thread of the turn that asked, and its departments; the compiled context, the gate summary and a teammate's channel show it only on threads its readers may read, and a record with no thread to no teammate. |
| The lens | Built per turn from the filtered context; a teammate who cannot read the turn's thread sees only its departments. |
| Live text | Reaches a person only when they can read everything the member's live request read, and only once the channel's history has been read. |
| A line that claims a thread | A chat line's thread and departments are only what placing it says; one it came with is dropped (`scopeLine`). |

### Hooks into DS Bot

| File | Change |
| :--- | :--- |
| `ds-bot/src/host/groups.js` | A member's line carries the turn that wrote it: `postInRound` takes it, and the member turn, the step lines, the round's logged posts, `postToRoom`'s two direct writes and every post of a late reply pass it on (`turn`, one field each). A member's prompt gets its round, and a round keeps the seqs of the lines it opened with (`opening`). The goal block is left out when `host/uomure` says so (one condition). `read_group_chat` names the Session that calls it. |
| `ds-bot/src/host/tools.js` | `maskClosedTools` restricts, on a member's Agent in a closed uomure channel, every tool `host/uomure` does not leave it, and the assembled prompt drops their guidance. |
| `ds-bot/src/host/memory-review.js` | In a uomure channel a teammate's message counts as a person's turn, and a member's line enters the group memory only when placed in a thread everyone reads (`groupBatch`). |
| `ds-bot/src/host/store.js` | Tells `host/uomure` when state.json was read again (one line). |
| `ds-bot/dev/mock-llm.mjs` | "what do you see" also lists, after "earlier:", what the member's model history still holds of the channel. |

### Added for uomure

| File | Purpose |
| :--- | :--- |
| `ds-bot/src/host/uomure/audience.js` | New: `covers`, who may read what, and `isPlaced`. |
| `ds-bot/src/host/uomure/history.js` | New: a model request's history cut to its thread. |
| `ds-bot/src/host/uomure/thread-view.js` | New: a compiled context cut to its thread. |
| `ds-bot/src/host/uomure/threads.js` | Keeps each member's model requests and each turn's thread, places a member's line by its turn, and gives a round the thread of the first person's line it opened with, else its first placed member line. |
| `ds-bot/src/host/uomure/index.js` | Cuts each request and compiled context to its thread, notes each request, places member lines and commit records by turn, keeps the channel's first department-only line (`privateFrom`), closes tools and the goal, scopes `read_group_chat` and the lens to the thread, and reads a channel's history again after state.json is reloaded. |
| `ds-bot/src/host/uomure/sight.js`, `gateway/view.js` | A placed member line takes its thread's departments; only an unplaced one is sealed. Commits show by their thread. Hidden rows in a row fold into one. A member's live text waits until the channel's history has been read. A channel whose history cannot be read is left out of `state`, and only a request about it fails. |
| `ds-bot/src/host/uomure/lens.js` | No longer seals lines: the context it shows is already the thread's. |

### M4b leftovers

A teammate's live Bot text waits until the channel's history check has run, and that check runs again after state.json is reloaded. A channel whose history cannot be read is refused alone; the rest of `state` is answered. Consecutive hidden rows fold into one. A message waiting in the channel's inbox joins a running round only when it replies to that round's thread (tested with an inbox in the harness). Image paste stays for M4f; visible metadata stays as documented.

### Tests

| File | Change |
| :--- | :--- |
| `ds-bot/test/uomure-thread-context.test.js` | New: the history and compiled-context cuts, placing by turn (a late reply after another thread's turn is sealed), a round's thread taken from the lines it opened with, Ken asking a Bot about a Finance-only line (he reads its answer; no Finance word in his views, his feed, the turn or the Bot's request), and the tools and goal closed once a channel has had a department-only line, with the team off: restricted on the Agent, their guidance gone, a call refused. |
| `ds-bot/test/uomure-host.js` | Each answer first makes the member's model request through the request listeners, from its Session so far; Agents have an inbox. A Host can start on another's state, as a restart does. |
| `ds-bot/test/uomure-threads.test.js` | A reply waiting in the channel's inbox joins the running round; a message on another thread stays there. |
| `ds-bot/test/uomure-sight.test.js`, `uomure-visibility.test.js` | M4b's sealing rewritten to M4c's: placed lines reach their thread's readers, the Writer's read of a Finance line happens on the Finance thread only (never from its own chat), a post from its own chat stays sealed, a Finance message keeps Finance across a restart before it is logged, the joined-round test sends messages with ids as DSH does, and the reload case calls `reloaded`. |

### Known limit: local agent CLIs

A member whose model is a local agent CLI (Claude Code, Codex, an ACP agent) resumes its own CLI session and runs its own shell and file tools. uomure cuts the request DS Bot sends it, but not what the CLI keeps or what its own tools reach, so such a member can carry one thread's text to another. Keep local agent CLIs out of channels that hold department-only lines until this is closed.

### Cost

On a scripted two-thread day (six rounds, ten member requests, the Host's real request path), the history a member's request carries fell from 218 to 195 tokens per request. Switching a member between threads drops segments from the middle of its history, so the reusable prompt-cache prefix fell from 35 to 16 tokens per request; fresh tokens went from 182 to 178. The system prompt and tool list, which a provider caches ahead of the history, are unchanged within a mode; closing tools shortens them once.

## M4d, Prior-Free F2.1 transport

Each uomure channel can now run the frozen prior-free `F2.1` communication protocol (`transport: 'f2_1'`) alongside the legacy `F1` protocol (`transport: 'f1'`). Small rooms (`<= 2` non-commit visible events) pass through without unnecessary compression; busy rooms run the unmodified frozen `F2_1_prior_free_frozen.py` inside `SandboxedCommV2Client` and `EnvelopeGuard` with a `600`-token budget, recency-ordered directive slots, reserved peer-handoff budget, single-line sanitization, and `#<id>` per-event rows so M4c `threadView` and `lens.js` keep full thread-level sight isolation. Newly enabled rooms in the UI default to `Prior-Free F2.1`, while legacy callers that omit `transport` stay on `f1`.

### Changed and added files

| File | Purpose |
| :--- | :--- |
| `ds-bot/src/host/uomure/python/protocols/F2_1_prior_free_frozen.py`, `F2_1_prior_free_frozen.sha256` | Vendored read-only frozen `F2.1` prior-free protocol and its SHA-256 checksum (checked at sidecar startup and worker spawn; tampered files exit with code 3). |
| `ds-bot/src/host/uomure/python/uomure_comm_v2/*` | Vendored stdlib-only `uomure_comm_v2` runtime (`guard.py`, `types.py`, `sandbox.py`, `_sandbox_worker.py`). |
| `ds-bot/src/host/uomure/python/sidecar.py`, `README.md` | Dual-transport (`f1` and `f2_1`) sidecar with atomic live switching, small-room pass-through, busy-room recency window, empty-`authority_scope` refusal, `committed_stamps` filtering, and single-line payload flattening. |
| `ds-bot/src/host/uomure/context.js`, `index.js` | Adds `PRIOR_FREE_BUDGET`, `TRANSPORTS`, `DEFAULT_TRANSPORT`, per-room transport persistence, and owner-only `uomure-transport` endpoint (blocked for Gateway teammates). |
| `ds-bot/src/client/uomure-panel.js`, `ds-bot/client.js` | Defaults newly enabled rooms in the UI to `Prior-Free F2.1` and adds an owner-only `Transport` selector (`Prior-Free F2.1` / `Legacy F1`); rebuilt `client.js`. |
| `ds-bot/test/uomure/test_sidecar.py`, `ds-bot/test/uomure-f2-1.test.js` | Unit and end-to-end coverage for integrity checks, carry-over, alert folding, peer handoffs, scope/forgery rejection, atomic transport switching, M4c thread isolation, and Gateway teammate access control. |

### Panel hierarchy and text weight

| File | Purpose |
| :--- | :--- |
| `ds-bot/src/client/styles.js` | Plain text at weight 450 and names, headings and key numbers at 600 (`--bt-weight-text`, `--bt-weight-strong`), since DSH's antialiased smoothing leaves 400 thin; sidebar names, the open one included, take the strong weight. The `.bt-uo-*` rules lay out the uomure panel. |
| `ds-bot/src/client/uomure-panel.js`, `ds-bot/client.js` | The panel reads like a departures board: Committed / Waiting / Blocked counts, the room context saved, one line for spoofed lines blocked, one row per commit request, member rows with a disclosure chevron and a 76px limit field, a lens that leads with tokens and marks blocked lines, and the transport as a segmented control. |
| `ds-bot/src/client/member-status.js` | Member names in a group's details take the strong weight. |
| `ds-bot/src/host/uomure/gate.js`, `index.js` | `gateEntries` gives the panel each request as a row (who, what, amount, why) in the view's `ledger`, next to the existing sentences. |
| `ds-bot/src/host/uomure/lens.js` | The lens also carries its line count, budget use and the kept-out lines that were blocked rather than filtered. |

## Files added by uomure

| File | Purpose |
| :--- | :--- |
| `app/assets/fish.svg`, `app/assets/fish-small.svg` | uomure's fish, output of uomure's avatar engine at the regular and small stroke weights. |
| `app/scripts/fish-svg.mjs` | Regenerates the two fish SVGs and `ds-bot/src/client/cast-art.js` from the avatar engine's folder, given as an argument. |
| `ds-bot/src/client/cast-art.js` | The cast as SVG markup in a 100-unit box: per creature its wash, silhouette and four wobbles, with ink at both stroke weights and eyes in every state; generated by `app/scripts/fish-svg.mjs`. |
| `ds-bot/src/client/cast.js` | DS Bot shape ids to creatures, titles and names to creatures, the wobble a Bot id picks, mark states to eye states, a creature's markup and silhouette, and the doze watch. |
| `app/test/uomure-no-updates.test.mjs` | A packaged start with no update feed never checks for updates. |
| `docs/uomure/PLAN.md`, `docs/uomure/MODIFIED.md` | The fork's plan and this list. |
| `docs/uomure/LAYOUT.md` | The spacing and corner scales, and the reason for each value. |
| `ds-bot/test/layout-scale.test.js` | The scale is defined once and its corners nest. The main surfaces take their corners and insets from it, and sidebar rows sit one inset from both edges. |
| `app/test/layout-scale.test.mjs` | The chat column and the composer sit one inset from both edges, and the start window's copy of the corners matches the scale. |
