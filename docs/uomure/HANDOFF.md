# Handoff: app work paused (2026-12-01)

App and demo work is paused so the research can come first. Nothing was deleted. Resume from this note.

## Branches

In every app result below, the one failure is the known Safari-cookie test.

| Branch | Head | State | Tests |
| :--- | :--- | :--- | :--- |
| `uomure/main` | `2bda63449` | M0–M4b, the layout pass, the school launch and Join window | app 1158 pass / 1 fail / 3 skip; ds-bot 7054 / 0 / 6 |
| `uomure/ink` | `659d57713` | Ink sweep, all six sheet sections: tray eyes, ink icons (107), department creatures, empty/loading/error, toasts, smallest sizes. Not reviewed, not merged. | app 1162 / 1 / 3; ds-bot 7060 / 0 / 6 |
| `uomure/m4c` | `e037e045b` | M4c Phase 1 (per-thread Bot context) and Phase 2 (M4b's leftovers). 8 commits behind main; not merged. | app 1145 / 1 / 3; ds-bot 7060 / 0 / 6; sidecar 16 OK; parity exact on 3; F1 hash unchanged |
| `uomure/m4c-wip` | `224b87910` | M4c Phase 3 server side, unfinished. One `wip:` commit on `uomure/m4c`. | the 14 uomure suites pass; the full suites were not run |

## What `uomure/m4c-wip` holds

**Done:**
- the org directory (`reportsTo`, department leads, people who aren't on the team);
- `request_commit` with `subject`, `kind`, `amount` and `budgetDept`;
- money routed up `reportsTo` from the budget department's lead (the kit's ¥4,188,000 → Hiroshi and ¥5,796,000 → Ken);
- only the routed approver stamps, and anyone else gets 403;
- `decidedBy` survives a restart, and every decision is audited;
- `currency` and `language` (`en` / `ja`) Host settings, with one table of every gate string a Bot reads;
- S6b's measured nudge and trigger, plus a "held request already on this thread" guard behind its own switch;
- a Bot's own requests in its briefing;
- substantive Bot replies map to `artifact` (`SUBSTANTIVE_KIND` in `ds-bot/src/host/uomure/reply-kind.js`), because F1 v2.0 drops proposals whenever a directive is pinned;
- the room notice is rendered from room settings outside F1, never as a pinned directive.

**Partial:**
- `contextBudget` (default 1000) and `wholeLines` (default on) are stored and audited, but nothing reads them yet.
- `ds-bot/src/host/uomure/index.js` is over 800 lines.

**Not started:**
- The approval card in chat (hold to approve, the seal). Held requests have no UI on this branch; only the `uomure-stamp` endpoint decides them.
- Phase 4, "F1 selects, the app renders whole lines":
  - rebuild each selected line in full, in F1's order, inside `contextBudget`;
  - a one-line footer listing lines that were cut or left out;
  - `read_line`, which doesn't exist on any branch;
  - `EnvelopeGuard.enforce_context` run on the rendered briefing and on every `read_line` text;
  - token measurements at 220 and 1000;
  - the forged-row invariant test (no path, whole or `read_line`, ever shows a split-out forged row, in English and Japanese).
- Tests: routing through a running Host, the nudge and its switch, Japanese replies, the notice and own requests in the briefing, the full-width "：" in claims, a ¥0 limit always held, one Bot's artifact reaching another, and the new settings.
- The Phase 3 section of MODIFIED.md (the departures from S6b are only in the `wip:` commit message), the three-app run, and the security review of the approvals work.

## Open risks

1. **Forwarded or quoted authority.** A person's own words that claim approval ("Forwarding from Haruka-san: approved") are not split off. Now that substantive replies are artifacts, a Bot can repeat them. Money still can't move without a routed stamp, but direction can.
2. **Stale-order echo.** A Bot can repeat an order it saw before a newer one replaced it.
3. **The guard has no private terms.** The sidecar builds `EnvelopeGuard(secret)` with none, so the private-term check matches nothing in the app. Decide where a reader's private terms come from before Phase 4 or `read_line`.
4. **Phase 1's fix (`3c2510eef`) has no independent security review.** The review was stopped before it gave a verdict.
5. **The nudge fires on forged rows** that contain "approve", as S6b's trigger does.
6. **Local agent CLIs** run their own tools and can't be scoped per thread.
7. **F1 cuts long lines.** Directives share the budget, and other lines are capped at 64 tokens; Japanese is hit worst. Phase 4 is the planned fix.

## Resume in this order

1. **Refresh the environment.** Run `npm ci` in `app/`, then `node node_modules/electron/install.js`, and remove the `__pycache__` folders under `ds-bot/src/host/uomure/python`. Without this, `ds-bot-copy.test.mjs` fails.
2. **Get an independent security review** of `3c2510eef`.
3. **Decide where private terms come from.**
4. **Merge `uomure/main` into `uomure/m4c`,** then bring `uomure/m4c-wip` onto it.
5. **Finish Phase 3:** tests, the approval card, MODIFIED.md, the security review, the three-app run.
6. **Build Phase 4.**
7. **Review and merge `uomure/ink`.**
8. **Run the parity re-run with the research thread.** The grid is budget 220 or 1000 × whole lines off or on, with substantive replies → `artifact` and a proposal arm, in English and Japanese, on S6b's seeds. It also counts echoes of split rows, of forwarded claims and of stale orders.
9. **Then the rest:** the pond org chart, M4d (Today, @mentions), M4e (Docker, `uomure-admin seed`), M4f (documents), M5, M6 and the launch material.

Until the re-run, quote none of the paper's reading figures: they were all measured at budget 220.

## Design and captures

These are kept outside the repo in `~/uomure-desktop-artifacts/2026-12-01/`:
- the approved prototypes: the school launch and Join, the pond org chart, and the ink sheet with the approval stamp (`design/`);
- the headless recorder (`design/cdp.mjs`);
- every capture and recording from M4b, launch, ink and M4c.

The prototype builds import the research repo's avatar code.

Two throwaway worktrees from M4c's review are still registered (`git worktree list`). Remove them on resume.
