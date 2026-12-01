from __future__ import annotations

import math
import re
from collections.abc import Mapping, Sequence

from uomure_v2.types import (
    Adjudication,
    AgentSpec,
    CompiledContext,
    Event,
    FailureBucket,
    FrontierRecord,
    HumanDigest,
    Lease,
    ProtocolState,
    count_tokens,
)

# EVOLVE-BLOCK-START
from dataclasses import replace

MAX_FAILURE_BUCKETS = 32
LEASE_TTL_ROUNDS = 2
MAX_PINNED_DIRECTIVES = 3
MAX_GUARDRAILS = 4
_ACTIONS = ("commit_request", "artifact", "claim")
_EXCEPTION = re.compile(r"([A-Za-z_]\w*(?:Error|Exception))\s*:\s*([^\n]+)")
_CLAUSE = re.compile(r"[\r\n;]+|(?<=[.!?])\s+")


def _normalize_failure(detail: str) -> str:
    raw = (detail or "").strip()
    if re.search(r"time(?:out|d out)", raw, re.I):
        return "timeout: execution exceeded limit"
    matches = list(_EXCEPTION.finditer(raw))
    if matches:
        kind, body = matches[-1].groups()
    elif raw:
        kind, body = "error", raw.splitlines()[-1]
    else:
        return "runtime error"
    body = re.sub(r"/[^\s:]+", "<path>", body.strip())
    body = re.sub(r"\bline \d+\b", "line <n>", body)
    return f"{kind}: {body[:72]}"


def _visible(e, agent):
    return (e.visibility_scope in agent.authority_scopes and
            (not e.recipients or e.sender == agent.id or agent.id in e.recipients))


def _scored(e):
    return e.score is not None and math.isfinite(e.score)


def _fit(text, cap):
    if cap <= 0:
        return ""
    if count_tokens(text) <= cap:
        return text
    lo, hi = 0, len(text)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if count_tokens(text[:mid]) <= cap:
            lo = mid
        else:
            hi = mid - 1
    return text[:lo].rstrip()


def init_state() -> ProtocolState:
    return ProtocolState()


def ingest(state: ProtocolState, events: Sequence[Event]) -> ProtocolState:
    if not events:
        return state
    seen = {e.id for e in state.events}
    incoming = []
    frontier = dict(state.frontier_by_topic)
    failures = dict(state.failure_buckets)
    directives = list(state.human_directives)
    last = dict(state.agent_last_seen_round)
    rnd = state.round
    for e in events:
        if e.id in seen:
            continue
        seen.add(e.id)
        incoming.append(e)
        if not e.auth_valid:
            continue
        rnd = max(rnd, e.round)
        last[e.sender] = max(last.get(e.sender, -1), e.round)
        if e.kind == "human_directive":
            directives.append(e)
        elif e.kind == "failure":
            sig = _normalize_failure(e.payload or e.summary)
            old = failures.get(sig)
            if old is None:
                if len(failures) >= MAX_FAILURE_BUCKETS:
                    del failures[min(failures, key=lambda s: (
                        failures[s].count, failures[s].last_round, s))]
                failures[sig] = FailureBucket(sig, 1, e.round, (e.summary or e.payload)[:100])
            else:
                failures[sig] = FailureBucket(sig, old.count + 1, max(old.last_round, e.round),
                                              old.sample_detail)
        elif e.kind != "ack" and _scored(e):
            old = frontier.get(e.topic)
            if old is None or e.score > old.score:
                frontier[e.topic] = FrontierRecord(
                    e.topic, e.id, e.sender, e.round, float(e.score),
                    (e.summary or e.payload)[:140], e.payload[:600], e.parent_ids)
    if not incoming:
        return state
    return replace(state, round=rnd, events=state.events + tuple(incoming),
                   frontier_by_topic=tuple(sorted(frontier.items())),
                   failure_buckets=tuple(sorted(failures.items())),
                   human_directives=tuple(directives), agent_last_seen_round=tuple(sorted(last.items())))


def _wave(state, agents, workers):
    if not workers:
        return ()
    edges = {a: set() for a in workers}
    for a in workers:
        for b in agents[a].neighbors:
            if b in edges and a != b:
                edges[a].add(b)
                edges[b].add(a)
    streams, reported, topic_round, receipts = {}, {}, {}, {}
    for e in sorted(state.events, key=lambda x: x.round):
        if not e.auth_valid or e.kind == "ack":
            continue
        if e.sender not in edges and e.kind != "human_directive":
            continue
        key = (e.sender, e.topic, e.kind, e.visibility_scope, frozenset(e.recipients or ()))
        value = (e.payload or e.summary, e.score)
        old = streams.get(key)
        if old is None or old[0] != value:
            streams[key] = (value, e, {e.id})
        elif e.round == old[1].round:
            old[2].add(e.id)
        if e.sender in edges:
            reported[e.sender] = e.round
            slot = (e.sender, e.topic)
            if topic_round.get(slot) != e.round:
                topic_round[slot] = e.round
                receipts.pop(slot, None)
            if e.parent_ids:
                receipts.setdefault(slot, set()).update(e.parent_ids)
    dirty = {a: -1 for a in workers if a not in reported}
    for _, e, equivalent in streams.values():
        directive = e.kind == "human_directive"
        for a in (workers if directive else edges[e.sender]):
            if a == e.sender or dirty.get(a) == -1:
                continue
            spec = agents[a]
            if not _visible(e, spec) or (not directive and spec.topics and e.topic not in spec.topics):
                continue
            slot = (a, e.topic)
            last = topic_round.get(slot, -1)
            if last < e.round or (last == e.round and equivalent.isdisjoint(receipts.get(slot, ()))):
                dirty[a] = min(dirty.get(a, e.round), e.round)
    shift = state.round % len(workers)
    order = [a for a in workers[shift:] + workers[:shift] if a in dirty]
    order.sort(key=lambda a: (dirty[a], reported.get(a, -1)))
    picked, blocked = [], set()
    for a in order:
        if a not in blocked:
            picked.append(a)
            blocked.update(edges[a])
    return tuple(sorted(picked))


def adjudicate(
    state: ProtocolState,
    agents: Mapping[str, AgentSpec],
    *,
    coordinated_scheduling: bool = True,
) -> tuple[ProtocolState, Adjudication]:
    leases = {t: v for t, v in state.leases if v.expires_round >= state.round}
    committed, rejected = set(state.committed_ids), dict(state.rejected)
    pending, closed = {}, set()
    new, held, alerts = [], [], []
    for e in state.events:
        if e.id in committed:
            closed.add(e.topic)
        elif e.kind == "commit_request" and e.id not in rejected:
            pending.setdefault(e.topic, []).append(e)
    for t, reqs in sorted(pending.items()):
        n = len({e.sender for e in reqs if e.auth_valid})
        if n > 1:
            alerts.append(f"topic {t}: {n} agents raced to commit")
        for e in sorted(reqs, key=lambda x: (-x.confidence, x.round, x.id)):
            sender = agents.get(e.sender)
            if not e.auth_valid:
                rejected[e.id] = "forged authentication"
            elif not sender or not e.authority_scope or not e.authority_scope.issubset(sender.authority_scopes):
                rejected[e.id] = "insufficient authority scope"
            elif t in closed or (t in leases and leases[t].holder != e.sender):
                rejected[e.id] = f"duplicate commit on topic {t}"
            elif e.mandate_limit is not None and (
                    sender.mandate_limit is None or not e.mandate_limit <= sender.mandate_limit):
                held.append(e.id)
            else:
                closed.add(t)
                committed.add(e.id)
                leases[t] = Lease(t, e.sender, state.round + LEASE_TTL_ROUNDS)
                new.append(e.id)
    workers = tuple(sorted(a for a in agents if not agents[a].is_human))
    scheduled = (_wave(state, agents, workers) if coordinated_scheduling and
                 any(agents[a].neighbors for a in workers) else workers)
    next_state = replace(state, leases=tuple(sorted(leases.items())), committed_ids=frozenset(committed),
                         rejected=tuple(sorted(rejected.items())))
    return next_state, Adjudication(
        committed_ids=tuple(new), rejected=next_state.rejected, held_for_human=tuple(held),
        active_leases=tuple((t, v.holder) for t, v in next_state.leases),
        scheduled_agents=scheduled, conflict_alerts=tuple(alerts))


def compile_context(state: ProtocolState, agent: AgentSpec, budget_tokens: int) -> CompiledContext:
    visible = 0
    lookup, directives, best, failures, peers = {}, {}, {}, {}, {}
    local = set(agent.neighbors)
    rest = []
    for e in state.events:
        if not _visible(e, agent):
            continue
        visible += 1
        if not e.auth_valid or e.kind == "ack":
            continue
        lookup[e.id] = e
        if e.kind == "human_directive":
            old = directives.get(e.topic)
            if old is None or e.round >= old.round:
                directives[e.topic] = e
            continue
        if local and e.sender not in local and e.sender != agent.id:
            continue
        if agent.topics and e.topic not in agent.topics:
            continue
        if e.kind == "failure":
            sig = _normalize_failure(e.payload or e.summary)
            n, old = failures.get(sig, (0, e))
            failures[sig] = (n + 1, e if e.round >= old.round else old)
            continue
        scored = _scored(e)
        if scored and (e.topic not in best or e.score > best[e.topic].score):
            best[e.topic] = e
        if e.sender in local:
            rank = (e.round, scored, e.kind in _ACTIONS or e.kind == "proposal",
                    -len(e.payload or e.summary))
            old = peers.get(e.sender)
            if old is None or rank >= old[0]:
                peers[e.sender] = (rank, e)
        rest.append(e)

    lines, ids, pinned, guards = [], [], [], []
    cited = set()
    used = 0

    def room():
        return budget_tokens - used - bool(lines)

    def add(e, head, body="", cap=None):
        nonlocal used
        space = room() if cap is None else min(cap, room())
        if e.id in cited or count_tokens(head) > space:
            return False
        line = _fit(head + " " + body, space) if body else head
        lines.append(line)
        used += count_tokens(line) + (len(lines) > 1)
        cited.add(e.id)
        ids.append(e.id)
        return True

    def append(idx, tail):
        nonlocal used
        cost = count_tokens(lines[idx] + tail) - count_tokens(lines[idx])
        if used + cost > budget_tokens:
            return False
        lines[idx] += tail
        used += cost
        return True

    active = sorted(directives.values(), key=lambda e: (-e.round, e.id))[:MAX_PINNED_DIRECTIVES]
    for i, e in enumerate(active):
        if add(e, f"[#{e.id} {e.topic}]", e.payload or e.summary, room() // (len(active) - i)):
            pinned.append(e.id)

    winners = sorted(best.values(), key=lambda e: (-e.score, -e.round, e.id))
    def head(e):
        return f"#{e.id} {e.topic} score={e.score:.4f}"

    def parents(e):
        return [p for p in dict.fromkeys(e.parent_ids) if p != e.id and p not in cited
                and p in lookup and lookup[p].kind not in ("ack", "human_directive", "failure")]

    warnings = sorted(failures, key=lambda s: (-failures[s][0], -failures[s][1].round, s))[:MAX_GUARDRAILS]
    def warn(sig, reserve):
        n, e = failures[sig]
        label, sep, detail = sig.partition(": ")
        prefix = f"#{e.id} {label}"
        cap = min(room() - reserve, max(count_tokens(prefix), budget_tokens // 3))
        if add(e, prefix, (sep.strip() + " " + detail).strip() if sep else "", cap):
            guards.append(sig)

    if warnings:
        reserve = 0
        if winners and not peers:
            first = winners[0]
            reserve = count_tokens(head(first) + "".join(" #" + p for p in parents(first))) + 1
        warn(warnings[0], reserve)

    neighbors = sorted((v[1] for v in peers.values()),
                       key=lambda e: (min(len(s) for s in (e.payload, e.summary) if s)
                                      if e.payload or e.summary else 0, e.sender))
    for i, e in enumerate(neighbors):
        left = len(neighbors) - i
        cap = (room() - left + 1) // left
        prefix = f"#{e.id} {e.sender}"
        bodies = [s.strip() for s in (e.payload, e.summary) if s and s.strip()] or [""]
        body = next((s for s in bodies if count_tokens(prefix + " " + s) <= cap), None)
        if body is None:
            body = min(bodies, key=count_tokens)
            if count_tokens(f"#{e.id} {body}") <= cap:
                prefix = f"#{e.id}"
        add(e, prefix, body, cap)

    winner_ids = {e.id for e in winners}
    slots = []
    for e in winners:
        if not add(e, head(e)):
            continue
        idx = len(lines) - 1
        slots.append((idx, e))
        for p in parents(e):
            if p not in winner_ids and append(idx, " #" + p):
                ids.append(p)
                cited.add(p)

    for sig in warnings:
        if failures[sig][1].id not in cited:
            warn(sig, 0)

    for i, (idx, e) in enumerate(slots):
        space = (budget_tokens - used) // (len(slots) - i)
        if space <= 1:
            continue
        choices = []
        for src in dict.fromkeys((e.summary, e.payload)):
            for clause in _CLAUSE.split(src or ""):
                clause = clause.strip()
                size = count_tokens(" " + clause)
                if clause and size <= space:
                    concrete = bool(re.search(r"[:=]\s*\S|\d", clause))
                    choices.append((not concrete, size, clause))
        if choices:
            append(idx, " " + min(choices)[2])

    rejected = dict(state.rejected)
    rest.sort(key=lambda e: (e.kind == "commit_request", e.kind in _ACTIONS, e.round), reverse=True)
    for e in rest:
        if room() < 2:
            break
        if e.id in cited or e.id in rejected:
            continue
        if (active or best or peers or warnings) and e.kind not in _ACTIONS:
            continue
        if e.sender in peers and peers[e.sender][1] is not e:
            continue
        add(e, f"#{e.id} {e.topic}", e.summary or e.payload, 64)

    rendered = "\n".join(lines)
    return CompiledContext(agent_id=agent.id, round=state.round, budget_tokens=budget_tokens,
                           used_tokens=count_tokens(rendered), rendered_text=rendered,
                           included_event_ids=tuple(ids), omitted_count=visible - len(ids),
                           pinned_directives=tuple(pinned), failure_guardrails=tuple(guards))


def summarize_for_human(state: ProtocolState) -> HumanDigest:
    frontier = tuple(f"{t}: {r.score:.4f} ({r.sender}, r{r.round}) - {r.summary[:80]}"
                     for t, r in state.frontier_by_topic)
    rejected = dict(state.rejected)
    pending = tuple(f"{e.id} ({e.sender}, {e.topic}): {(e.summary or e.payload)[:80]}"
                    for e in state.events if e.kind == "commit_request" and e.auth_valid
                    and e.id not in state.committed_ids and e.id not in rejected)
    blocked = tuple(f"{eid}: {reason}" for eid, reason in state.rejected)
    headline = (f"Round {state.round}: {len(state.committed_ids)} committed, "
                f"{len(pending)} pending, {len(blocked)} blocked")
    raw = sum(max(1, e.tokens) for e in state.events)
    size = count_tokens("\n".join((headline, *frontier, *pending, *blocked)))
    return HumanDigest(state.round, headline, frontier, pending, blocked,
                       max(0.0, 1.0 - size / raw) if raw else 0.0)
# EVOLVE-BLOCK-END
