# M4 design: people on one shared uomure Host

Line numbers are against `uomure/main` at `994cde3bf`, with the avatars merge still uncommitted. `DSH/` means `app/node_modules/@deepseek-ai/`. I only read code. Nothing here was run.

## What DS Bot gives us

- **Host outside the app.** Docker runs `dsh --profile web` on one concrete address, and refuses wildcard addresses because they "expose remote code execution". It prints one launch token per process, and `/?token=` turns that token into a signed cookie. DSH can serve TLS (`--tls-cert`), but Docker never passes the flag and its README expects a reverse proxy (A1, A2).
- **No handler knows who is asking.**
  - Every authenticated browser is the same `{kind:'owner'}` peer, and `handle()` receives only `{requestOrigin}` or a `remote` flag (A3).
  - Phone and relay device ids are dropped before `serve()` (A4).
  - Only the local API has a principal: scrypt-hashed tokens, scopes, an auth-failure limit and `api-audit.jsonl` (A5). That is the pattern to copy.
  - The owner cookie can reach every endpoint, terminal, file and key, and DSH may not be patched. **So teammates must come in through a door uomure owns.**
- **One human everywhere.**
  - Human lines carry a hard-coded `who:'User'`, and `rowOf` drops identity.
  - `answerApproval(id, choice)` records no answerer.
  - The inbox and the SSE feed go to every client, and prefs are global.
  - uomure's own code fixes `USER='user'`, `TOPIC='room'` and `PERSON='user'` (A6).
  - F1 keys directives by topic (A7). With one topic, every member sees only the latest human line from anyone.
- **Electron can show a remote origin.** The client uses relative `api/bot` URLs, and the preload and IPC guards compare against one `origin`. There is no switch to skip the embedded Host, and file features assume local paths (A8).

## Architecture

```
teammate app ──https──▶ tailscale serve ──▶ uomure Gateway (127.0.0.1) ─┐
Host owner's window ──DSH owner cookie──▶ DSH Web ──────────────────────┤
                                       DS Bot Host (rooms, waits, ledger) ──▶ sidecar (guard + F1)
```

- **The Gateway** (`host/uomure/gateway/`) is a second `http.createServer`, built like `api/index.js`.
  - It serves the `app/ui` bundle, `POST /api/bot` and `GET /api/bot/feed` at their usual paths, so the client runs unchanged.
  - Each request becomes `handle(endpoint, payload, signal, {remote:true, person})`, but only for **allowlisted** endpoints.
  - The Host serving the UI means client and Host versions never drift.
- **The owner's window** stays on DSH and maps to the person flagged `hostOwner`.
- **One gate for everyone:** one coordination DB and one sidecar.

## People store

The store is `uomure/people.json`, written atomically:

```
Person  { id:'p_<rand>', name, title, departments[], limit, admin, hostOwner?, disabled? }
Token   { id, personId, scryptHash, createdAt, lastUsedAt, revokedAt? }   // uom_<id>_<secret>, shown once
Session { id, personId, tokenId, hash, device, lastSeenAt, expiresAt }
room.uomure.people = [{ personId, owner? }]   // membership, one owner per channel
```

- **First admin.** Turning team mode on creates the `hostOwner` person as admin. On Docker, the DSH launch-token login does the same.
- **Who manages people.** Admins invite, edit, revoke, and set membership. Channel owners may also add members to their own channel.
- **Tokens are opaque handles.** Departments and limits live on the person, so a change applies on the next request.
- **Limits must be finite.** F1 holds a stamp whose sender has `mandate_limit=None` (`F1_frozen.py:202-204`).

## Sign-in, transport, hardening

- **Sign-in.**
  - The start window gets a "Join a team" card, a third `START_KINDS` entry, that asks for a URL and a token.
  - Main posts `{token, device}` in the body to `/uomure/session`.
  - The Gateway sets `uom_s` as `HttpOnly; Secure; SameSite=Strict`, sliding over 30 days, in a `persist:team-<sha(origin)>` partition.
  - A browser uses the same form, served by the Gateway.
  - The client keeps only the cookie; the token is never stored.
  - In team mode, main skips `chooseLocations`/`startEngine` and drops the local-only preload methods. Updates and telemetry stay off: both need explicit env or config today (A8).
- **Revocation.** An admin can revoke a token, a session or a person. The person gets 401 and their feeds close at once, and the window returns to "Join a team".
- **Transport: use Tailscale**, with `tailscale serve --https=443 http://127.0.0.1:<port>`.
  - *Pros:* real TLS with no config, the Host stays off the internet, tailnet ACLs act as a second fence, and the owner already uses it.
  - *Cons:* every teammate must join the tailnet, and all traffic arrives from 127.0.0.1.
  - *Alternatives:* Caddy with Let's Encrypt suits a public server, but exposes the Host to the internet. DSH's `--tls-cert` secures only the owner door.
  - The Gateway allows plain HTTP only on loopback, for development.
- **Origin and CSRF.**
  - `Host` must equal the configured public authority, which blocks DNS rebinding.
  - Every POST needs an `Origin` matching that authority, a JSON content type, and the Strict cookie.
- **Rate limits** key on tokens and sessions, never IP:
  - 10 failed sign-ins per minute per token id, and 30 per minute overall
  - 120 requests per minute per session
  - 20 sends per minute per person
- **Audit log** (`uomure/audit.jsonl`) is append-only. Each entry is `{at, actor, action, target, detail, prev}`, where `prev` is the sha256 of the previous entry. It records:
  - sign-ins and their failures
  - person and token changes
  - membership changes
  - approvals routed, re-routed and decided

## Room lines carry their person

- **New fields.**
  - Ledger lines gain `personId`, and `who` becomes the person's name. `appendLine` already keeps any field.
  - `sendUser` takes `{personId}`, and `turns.js:1663` reads it from `event.data.source`.
  - `rowOf` passes the person through.
- **Forgery.** People's names are reserved the same way as `USER_NAMES`. A Bot's `Rin: …` row is then forged and dropped.
- **Signing.**
  - `agentsOf` emits one human agent per member, `{id:p_<id>, role:'human', scopes:['org',...departments], mandate:limit}`, replacing the single `USER`.
  - `eventsOf` uses `line.personId`.
  - The Host is the sidecar's only caller and vouches for each sender; the guard signs as today.
- **Per-person view**, built like `reading.js`:
  - A line whose `scope` shares no department with the viewer becomes `{kind:'hidden', scopeName:'Finance only'}`, with no text and no sender.
  - This applies to the person's `state`, to `uomure-room`, and to the feed's `message` and `stream` events. The feed needs a map from sessionId to room and thread.
  - Raw `session-follow` stays off the allowlist.

## Threads are topics

- **Topics.** A person's new channel message starts a thread, `threadId=G<seq>`, with topic `t:<threadId>`.
  - Replies carry both, whether from people or from the Bots they wake.
  - F1 then pins up to three live threads (`MAX_PINNED_DIRECTIVES`) instead of one.
  - Commit topics stay as the Bots name them, so one commit per topic still holds across threads.
- **Departments.** A reply takes the root's `scope` and cannot widen it.
  - A Bot's reply goes to the sidecar as one event per department, like M3b's scoped person lines.
  - This fixes the "a reply to a private message is not private" leak.
- **Seam.**
  - `runRoundFrom`/`postInRound` stamp the opening line's `threadId` onto every line in the round.
  - `delegate_work` keeps it in `meta_json`.
  - In uomure rooms, a message on another thread queues behind the running round instead of joining it.
- **@mentions of people.** `@Name` that resolves to a person adds `mentionRefs:[{kind:'person', id}]`. It wakes no Bot and is not a protocol event.
  - The person gets an inbox item `{kind:'mention', room, threadId, by}` and a `notify` sent to their sessions only.
  - Mentioning someone outside the thread's departments is refused: "Ken can't read Finance only".

## Approvals go to the person who owns them

- **Routing.** A person covers a held request `{role, amount}` when `role ∈ departments` and `limit ≥ amount`. The approver is the first match:
  1. the channel owner
  2. otherwise, the covering member with the smallest limit
  3. otherwise, any covering person; they see only the card
  4. otherwise, nobody. Admins see "No one can approve $52k", with a "Route again" action.
- **Where it's stored.** `approver` goes in the wait's `meta_json`, which needs no migration. A disabled approver triggers re-routing.
- **What others see.**
  - Members see "Waiting on Haruka", then "Haruka approved Gamma's $52k request".
  - `approval-answer` from anyone else gets 403.
  - DS Bot's own approvals (sandbox, secrets) stay with the Host owner.
- **The stamp.**
  - `answerApproval(id, choice, {by})` sets `resolution.by`.
  - `stampEvent(record, by)` sets `sender: by` and `mandate_limit: amount`, so **F1 itself checks** the approver's departments and limit (`F1_frozen.py:198-204`).
  - If F1 holds the stamp anyway, the request routes upward.
- **The F1 gap.** Frozen F1 never records a decision, so decisions stay in the sidecar, now keyed by person.
  - `decided: set` becomes `decisions: {request: {by, approved, at}}`.
  - The Host record gains `decidedBy`, which replay restores.

## Today per person

`uomure-today` is computed on the Host for whoever is signed in, and refetched on each `revision`.

| Section | Contents |
| :--- | :--- |
| **Needs you** | waits where `approver = me`, unread mentions, and questions to me |
| **Waiting on others** | open approvals in my threads or channels, with the approver's name |
| **Decided** | decided approvals, with who decided |
| **Channels** | a card per room I belong to: the digest status line, owner, agents and `waitsOn` |

Inbox items carry an `assignee`, and the `shown` dedupe set is kept per person.

## Single-user on purpose

These stay with the Host owner and off the allowlist:
- provider keys and models
- creating and configuring Bots
- plugins, schedules and memory editing
- workspace folders and settings
- usage, which stays global; room lines carry `personId` so it can be split later
- DS Bot private chats
- IM, phone and relay

Local agents such as the `claude` CLI run on the **owner's** sign-in, so teammates spend the owner's account, and the People screen says so. Appearance settings are kept per window.

## Milestones

Every check runs the same setup:
- one throwaway Host on `dev/mock-llm.mjs`, with the Gateway on loopback
- one app per person, each with its own `DS_BOT_SHELL_DATA`

| Milestone | Builds | Check |
| :--- | :--- | :--- |
| **M4a** | people, tokens and sessions; the Gateway and its allowlist; Join card; team mode; `personId`; per-person agents | Haruka mints tokens and Rin and Ken join. Rin's line reads "Rin" in all three windows. Revoking Ken returns him to Join. Rin gets 403 on `providers-*`. |
| **M4b** | threads and topics; inherited departments; the "Finance only" row; feed filtering; round queue | Ken (Eng) sees only "Finance only" for Haruka's Finance thread and its mock reply, and no stream text. The lens shows two pinned threads. |
| **M4c** | routing; the non-approver 403; per-person stamps and decisions; audit log | `commit budget 52000 …` reaches Haruka's Needs you. Rin sees "Waiting on Haruka" and gets 403. With Haruka capped at 50k, it routes to Ken. `decidedBy` survives a restart. |
| **M4d** | `uomure-today`; per-person inbox and notify; people mentions | `@Ken` appears only in Ken's Needs you. `@Ken` in a Finance thread is refused. |
| **M4e** | the Docker image ships `app/ui/dist` and the Gateway; `uomure-admin` CLI; Tailscale docs | Compose up, create the admin by CLI, and an app joins at `https://<node>.ts.net`. |

## Tests to add

- **Gateway:** sign-in, the rate limit, the Host/Origin checks, a 403 off the allowlist, and a revoked feed closing.
- **Lines:** `personId`, a forged `Rin:` row dropped, and agents per person (`test_sidecar.py`).
- **Visibility:** the person-shaped `state`, the `stream` filter, and replies inheriting their thread's departments.
- **Threads:** one topic per thread, several pinned directives, and the round queue.
- **Approvals:** routing order, the 403, F1 holding a stamp over the approver's limit, `decidedBy` after replay, and the audit chain.
- **Today:** a fixture with three people.
- **App:** team mode starts no Host and loads only the trimmed preload.
- **End to end:** a script that runs three instances.

## Risks and unverified

- **Rounds across threads.** The four "joins a running round" hooks in `groups.js` are the delicate part.
- **Stream leaks.** A `stream` event must map to its thread's departments before it is sent.
- **Shared account.** Teammates spend the owner's model account.
- **One exemption.** The owner's DSH window bypasses the Gateway, and must be the only thing that does.
- **Not verified:**
  - Tailscale serve's forwarded headers.
  - F1's lease check (`F1_frozen.py:200`) with a stamp from a person who is not the requester. Today this is exercised only by the single `user`.
  - The single-instance lock separating instances by `userData`.
  - The README's `(LAN: …)` line, which I could not find in DSH.

## Appendix: file:line

- **A1, Docker and DSH Web:**
  - `docker/entrypoint.sh:52-59,65-79`
  - `docker-compose.yml:14-28`
  - `docker/Dockerfile:20-25,47-48`
  - `docker/README.md:42-50,80-103,158-160`
  - `DSH/dsh-web-app/lib/startup.js:25,48-55`
  - `DSH/dsh-host-webserver/lib/index.js:304,488-501`
- **A2, launch token and cookie** (`DSH/dsh-client-connection/lib/index.js`):
  - `294-299`: the launch token
  - `335-349`: the cookie is `HttpOnly; SameSite=Strict`, and `Secure` only with DSH's own TLS
  - `458-479`: `/?token=`
  - `1017`: 30 days
- **A3, admission and the shared owner:**
  - same file, `240-250`: the Host, Origin and `Sec-Fetch-Site` checks
  - same file, `741-750`: `admit` gives the shared `browserPeer`
  - same file, `781-784`: `/connect` peers are owners too
  - same file, `826-831`
  - `host/channel.js:687-689,1886-1900`
  - `host/feed.js:139,180-187`
- **A4, phone and relay:**
  - `host/phone.js:36,118-127,322-334,388-420,479-497`
  - `link/src/pairing.ts:15-22,65-76,152-184`
  - `host/remote.js:179-206`
  - `shared/remote-endpoints.js:10,59,87`
  - `shared/browser-endpoints.js:6`
  - `channel.js:1697`
- **A5, local API:**
  - `host/api/auth.js:8-32,75-101,649-699,810-856,983-985,1150-1171,1300-1331`
  - `host/api/index.js:69-110,144-158,251`
- **A6, the single human:**
  - `groups.js:131-140,144,292-354,600-628,672-679,3491,4053,4208`
  - `shared/mentions.js:8-11`
  - `room-message.js:83-100`
  - `channel.js:94-101,489-560,1061-1068,1734-1784`
  - `turns.js:1663-1675`
  - `approvals.js:153-196,609-682`
  - `coordination-db.js:378-391`
  - `inbox.js:1-11,66-200,216-238`
  - `store.js:55,560,1541`
  - `usage.js:10-12,303-306`
  - `memory-review.js:156-267,526-573`
  - `mobile.js:282`
  - `approval-review.js:224-252`
  - `ledger.js:805`
  - `uomure/context.js:14-16,34-37,96-111`
  - `uomure/index.js:73-74,163-171,278,354-404`
  - `uomure/gate.js:13,66-82,138`
  - `uomure/reading.js:17,26`
  - `uomure/python/sidecar.py:216-223,399-438`
- **A7, F1:** `uomure/python/protocols/F1_frozen.py:25,137,196-206,230-240`
- **A8, the Electron shell:**
  - `app/src/main.mjs:107,249-256,298,323,419-428,527-533,683-720,856-872,1843-1846,2054-2057,2128-2161,2201-2233,2277-2285`
  - `app/src/preload.cjs:12,19`
  - `app/src/host.mjs:82-84`
  - `app/ui/index.html:5`
  - `ds-bot/src/client/api.js:5,12`
  - `app/src/start-window.mjs:30`
  - `host/engine-settings.js:78-85`
  - `host/telemetry.js:20,113-127,303-328`
  - `ds-bot/src/client/settings.js:248-282`
  - `app/ui/src/right-panel.js:185,840,1259,1282`
