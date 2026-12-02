# uomure desktop: plan

uomure is a shared workspace for people and their AI teammates. Its backbone is an evolved coordination protocol that decides what each agent reads, who wakes, which commits go through, and which requests wait for a person's stamp. This repository is a fork of [DS Bot](https://github.com/Fei-Craft/DS-Bot) (Apache-2.0). DS Bot provides the desktop app, the Host, model providers and durable delivery; uomure adds the protocol, the people model and its own interface.

## How uomure fits into DS Bot

- **Protocol as a sidecar.** A supervised Python process holds the `EnvelopeGuard` (HMAC signing, scopes, one commit per topic, mandate limits) and runs the frozen protocol in a child process over JSON lines, the same split the benchmarks used. The packaged app already ships CPython 3.12, and the protocol is standard library only. The protocol code is never ported, so the product runs exactly what was measured.
- **The Host is the trusted entry point.** It knows each line's real author from its Session and asks the sidecar to sign it. Text that claims another sender, such as a bot's message containing a `User:` line, arrives unsigned and is dropped.
- **Fail closed.** If the sidecar is down, uomure rooms pause and commits stay held.
- **Thin core edits.** Every change to DS Bot's core is a one-line call into `ds-bot/src/host/uomure/` and is active only for rooms with `protocol === 'uomure'`. Everything else stays upstream behaviour, so upstream merges stay cheap.

| uomure step | DS Bot seam |
| :--- | :--- |
| Compile each agent's context | `roomPrompt` / `unseenWindow` in `groups.js` |
| Decide who wakes | `openingCall` in `groups.js` |
| Gate commits; hold over-mandate requests | new `request_commit` tool plus the existing approval waits |
| Per-scope and per-person visibility | `unseenWindow`, `read_group_chat`, `groupRows` |
| Drop forged lines | structural line rendering instead of raw `speaker: body` |

## What we add

People with scopes and mandate limits, a signed-in identity per person, approvals routed to the person who owns the decision, a Today inbox per person, threads, @mentions of people, a canvas page per channel, and a lens on what each agent read. The interface follows the design in the research repo's `apps/workspace/src/product`.

## What we hide

Chat-app connectors, phone and browser remote, browser and computer use, Office, ChatGPT sign-in, DeepSeek voice and OCR services, and the Chief onboarding. They stay in the code so upstream merges stay clean.

## Milestones

Each milestone ends in something that runs on the bundled mock model with no keys.

1. **M0, fork hygiene.** The app starts as uomure: our name, app id and fish icon. Telemetry is removed, auto-update is off until we publish releases, and NOTICE records the fork.
2. **M1, observe-only sidecar.** Room lines flow into the sidecar and a digest panel shows the protocol's view.
3. **M2, commits.** `request_commit`, adjudication and the guard: a held commit becomes an approval card, then a stamp.
4. **M3, context and visibility.** Compiled context, structural rendering, lens data, and a rerun of the enterprise scenarios to check parity with the benchmark.
5. **M4, people.** One shared Host per team; each person signs in from their own app with a personal token through a uomure Gateway (Tailscale by default). Departments and limits per person, threads as protocol topics, approvals routed to the person who owns them, Today per person, @mentions of people. Design and milestones M4a–M4e: [M4-design.md](M4-design.md).
6. **M5, interface.** Today, channels, threads, canvas, lens and Lab, built in `app/ui`.

## Working with upstream

Work happens on `uomure/main`. Upstream release tags are merged in, never rebased. After each merge: regenerate `client.js`, run `npm test`, then the uomure parity suite. Nothing is pushed upstream from here except fixes that help DS Bot on their own, such as the structural line rendering.

## Licence

DS Bot is Apache-2.0 and its NOTICE stays intact, including the MIT notices for files derived from DeepSeek Harness. Files we change carry a note saying so. The licence grants no trademark rights, so this fork does not use the DS Bot name or logo.
