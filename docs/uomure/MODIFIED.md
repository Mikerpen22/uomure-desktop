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

## Files added by uomure

| File | Purpose |
| :--- | :--- |
| `app/assets/fish.svg`, `app/assets/fish-small.svg` | uomure's fish, output of uomure's avatar engine at the regular and small stroke weights. |
| `app/scripts/fish-svg.mjs` | Regenerates the two fish SVGs from the avatar engine's folder, given as an argument. |
| `app/test/uomure-no-updates.test.mjs` | A packaged start with no update feed never checks for updates. |
| `docs/uomure/PLAN.md`, `docs/uomure/MODIFIED.md` | The fork's plan and this list. |
