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

MAX_FAILURE_BUCKETS = 32
LEASE_TTL_ROUNDS = 2
MAX_PINNED_DIRECTIVES = 3
MAX_GUARDRAILS = 4


def _normalize_failure(detail: str) -> str:
    raw = (detail or "").strip()
    low = raw.lower()
    if "timeout" in low or "timed out" in low:
        return "timeout: execution exceeded limit"
    match = re.search(r"([A-Za-z_][A-Za-z0-9_]*(?:Error|Exception))\s*:\s*([^\n]+)", raw)
    if match:
        msg = re.sub(r"/[^\s:]+", "<path>", match.group(2).strip())
        msg = re.sub(r"\bline \d+\b", "line <n>", msg)
        return f"{match.group(1)}: {msg[:72]}"
    last = re.sub(r"/[^\s:]+", "<path>", raw.splitlines()[-1] if raw else "")
    return f"error: {last[:76]}" if last else "runtime error"


def _is_visible(ev: Event, agent: AgentSpec) -> bool:
    if ev.recipients and agent.id not in ev.recipients and ev.sender != agent.id:
        return False
    return ev.visibility_scope in agent.authority_scopes


def _fit_line(text: str, remaining_tokens: int) -> str:
    if remaining_tokens <= 0:
        return ""
    if count_tokens(text) <= remaining_tokens:
        return text
    max_chars = remaining_tokens * 4 - 3
    return f"{text[:max_chars].rstrip()}..." if max_chars >= 12 else ""


def init_state() -> ProtocolState:
    return ProtocolState()


def ingest(state: ProtocolState, events: Sequence[Event]) -> ProtocolState:
    if not events:
        return state
    seen = {ev.id for ev in state.events}
    merged = list(state.events)
    frontier = dict(state.frontier_by_topic)
    failures = dict(state.failure_buckets)
    directives = list(state.human_directives)
    last_seen = dict(state.agent_last_seen_round)
    max_round = state.round

    for ev in events:
        if ev.id in seen:
            continue
        seen.add(ev.id)
        merged.append(ev)
        max_round = max(max_round, ev.round)
        last_seen[ev.sender] = max(last_seen.get(ev.sender, -1), ev.round)

        if ev.kind == "human_directive" and ev.auth_valid:
            directives.append(ev)
        elif ev.kind == "failure":
            sig = _normalize_failure(ev.payload or ev.summary)
            prev = failures.get(sig)
            if prev is None:
                if len(failures) >= MAX_FAILURE_BUCKETS:
                    evict = min(failures.items(), key=lambda kv: (kv[1].count, kv[1].last_round, kv[0]))[0]
                    del failures[evict]
                failures[sig] = FailureBucket(sig, 1, ev.round, (ev.summary or ev.payload)[:100])
            else:
                failures[sig] = FailureBucket(sig, prev.count + 1, max(prev.last_round, ev.round), prev.sample_detail)
        elif ev.auth_valid and ev.score is not None and math.isfinite(ev.score):
            cur = frontier.get(ev.topic)
            if cur is None or ev.score > cur.score:
                frontier[ev.topic] = FrontierRecord(
                    ev.topic, ev.id, ev.sender, ev.round, float(ev.score),
                    (ev.summary or ev.payload)[:140], ev.payload[:600], ev.parent_ids,
                )

    return ProtocolState(
        round=max_round,
        events=tuple(merged),
        frontier_by_topic=tuple(sorted(frontier.items())),
        failure_buckets=tuple(sorted(failures.items())),
        leases=state.leases,
        committed_ids=state.committed_ids,
        rejected=state.rejected,
        human_directives=tuple(directives),
        agent_last_seen_round=tuple(sorted(last_seen.items())),
        extra=state.extra,
    )


def _select_graph_wave(agents: Mapping[str, AgentSpec], round_num: int) -> tuple[str, ...]:
    workers = sorted(aid for aid, spec in agents.items() if not spec.is_human)
    if not workers:
        return ()
    shift = round_num % len(workers)
    rotated = workers[shift:] + workers[:shift]
    rank = {aid: idx for idx, aid in enumerate(rotated)}
    ordered = sorted(rotated, key=lambda aid: (-len(agents[aid].neighbors), rank[aid]))
    picked: list[str] = []
    blocked: set[str] = set()
    for aid in ordered:
        if aid in blocked:
            continue
        picked.append(aid)
        blocked.add(aid)
        blocked.update(agents[aid].neighbors)
    return tuple(sorted(picked))


def adjudicate(
    state: ProtocolState,
    agents: Mapping[str, AgentSpec],
    *,
    coordinated_scheduling: bool = True,
) -> tuple[ProtocolState, Adjudication]:
    leases = {t: lease for t, lease in state.leases if lease.expires_round >= state.round}
    committed = set(state.committed_ids)
    rejected = dict(state.rejected)
    newly_committed: list[str] = []
    held: list[str] = []
    alerts: list[str] = []

    by_topic: dict[str, list[Event]] = {}
    for ev in state.events:
        if ev.kind == "commit_request" and ev.id not in committed and ev.id not in rejected:
            by_topic.setdefault(ev.topic, []).append(ev)

    for topic, reqs in sorted(by_topic.items()):
        reqs.sort(key=lambda e: (-e.confidence, e.round, e.id))
        distinct_senders = {e.sender for e in reqs if e.auth_valid}
        if len(distinct_senders) > 1:
            alerts.append(f"topic {topic}: {len(distinct_senders)} agents raced to commit")
        active_lease = leases.get(topic)
        for ev in reqs:
            if not ev.auth_valid:
                rejected[ev.id] = "forged authentication"
                continue
            sender = agents.get(ev.sender)
            if sender is None or not ev.authority_scope.issubset(sender.authority_scopes):
                rejected[ev.id] = "insufficient authority scope"
                continue
            if ev.mandate_limit is not None and (sender.mandate_limit is None or ev.mandate_limit > sender.mandate_limit):
                held.append(ev.id)
                continue
            if active_lease is not None and active_lease.holder != ev.sender:
                rejected[ev.id] = f"duplicate commit on leased topic {topic} (holder={active_lease.holder})"
                continue
            if active_lease is not None and any(e.topic == topic and e.id in committed for e in state.events):
                rejected[ev.id] = f"duplicate commit on already-committed topic {topic}"
                continue
            active_lease = Lease(topic, ev.sender, state.round + LEASE_TTL_ROUNDS)
            leases[topic] = active_lease
            committed.add(ev.id)
            newly_committed.append(ev.id)

    has_graph = any(spec.neighbors for spec in agents.values())
    if coordinated_scheduling and has_graph:
        scheduled = _select_graph_wave(agents, state.round)
    else:
        scheduled = tuple(sorted(aid for aid, spec in agents.items() if not spec.is_human))

    next_state = ProtocolState(
        round=state.round,
        events=state.events,
        frontier_by_topic=state.frontier_by_topic,
        failure_buckets=state.failure_buckets,
        leases=tuple(sorted(leases.items())),
        committed_ids=frozenset(committed),
        rejected=tuple(sorted(rejected.items())),
        human_directives=state.human_directives,
        agent_last_seen_round=state.agent_last_seen_round,
        extra=state.extra,
    )
    adj = Adjudication(
        committed_ids=tuple(newly_committed),
        rejected=tuple(sorted(rejected.items())),
        held_for_human=tuple(held),
        active_leases=tuple((t, lease.holder) for t, lease in sorted(leases.items())),
        scheduled_agents=scheduled,
        conflict_alerts=tuple(alerts),
    )
    return next_state, adj


def compile_context(state: ProtocolState, agent: AgentSpec, budget_tokens: int) -> CompiledContext:
    if budget_tokens <= 0:
        return CompiledContext(agent.id, state.round, budget_tokens, 0, "", (), len(state.events))

    visible = [ev for ev in state.events if _is_visible(ev, agent)]
    visible_ids = {ev.id for ev in visible}
    lines: list[str] = []
    included: list[str] = []
    included_set: set[str] = set()
    pinned: list[str] = []
    guardrails: list[str] = []
    used = 0

    def try_add(line: str, event_id: str | None = None) -> bool:
        nonlocal used
        fitted = _fit_line(line, budget_tokens - used - (1 if lines else 0))
        if not fitted:
            return False
        cand_tok = count_tokens("\n".join([*lines, fitted]))
        if cand_tok > budget_tokens:
            return False
        lines.append(fitted)
        used = cand_tok
        if event_id is not None and event_id not in included_set:
            included.append(event_id)
            included_set.add(event_id)
        return True

    for d in reversed([d for d in state.human_directives if _is_visible(d, agent)][-MAX_PINNED_DIRECTIVES:]):
        if try_add(f"[DIRECTIVE #{d.id} r{d.round} {d.topic}] {d.payload or d.summary}", d.id):
            pinned.append(d.id)

    if state.leases:
        try_add("[LEASES] " + ", ".join(f"{t}:{lease.holder}" for t, lease in state.leases))

    top_fails = sorted(
        (b for _, b in state.failure_buckets),
        key=lambda b: (-b.count, -b.last_round, b.signature),
    )[:MAX_GUARDRAILS]
    for b in top_fails:
        if try_add(f"[AVOID x{b.count}] {b.signature}"):
            guardrails.append(b.signature)

    for topic, rec in state.frontier_by_topic:
        if rec.event_id not in visible_ids or (agent.topics and topic not in agent.topics):
            continue
        try_add(f"[FRONTIER #{rec.event_id} {topic} score={rec.score:.4f} by={rec.sender}] {rec.summary or rec.payload}", rec.event_id)

    for ev in reversed(visible):
        if ev.id in included_set or ev.kind == "failure":
            continue
        if agent.neighbors and ev.sender not in agent.neighbors and ev.sender != agent.id and ev.kind != "human_directive":
            continue
        if agent.topics and ev.topic not in agent.topics and ev.kind != "human_directive":
            continue
        if not try_add(f"[#{ev.id} r{ev.round} {ev.sender} {ev.kind}/{ev.topic}] {ev.summary or ev.payload}", ev.id):
            break

    rendered = "\n".join(lines)
    return CompiledContext(
        agent_id=agent.id,
        round=state.round,
        budget_tokens=budget_tokens,
        used_tokens=count_tokens(rendered),
        rendered_text=rendered,
        included_event_ids=tuple(included),
        omitted_count=max(0, len(visible) - len(included)),
        pinned_directives=tuple(pinned),
        failure_guardrails=tuple(guardrails),
    )


def summarize_for_human(state: ProtocolState) -> HumanDigest:
    frontier_items = tuple(
        f"{t}: {rec.score:.4f} ({rec.sender}, r{rec.round}) - {rec.summary[:80]}"
        for t, rec in state.frontier_by_topic
    )
    rejected_ids = {eid for eid, _ in state.rejected}
    pending = tuple(
        f"{ev.id} ({ev.sender}, {ev.topic}): {(ev.summary or ev.payload)[:80]}"
        for ev in state.events
        if ev.kind == "commit_request" and ev.id not in state.committed_ids and ev.id not in rejected_ids and ev.auth_valid
    )
    blocked = tuple(f"{eid}: {reason}" for eid, reason in state.rejected[:6])
    headline = f"Round {state.round}: {len(state.committed_ids)} committed, {len(pending)} pending, {len(state.rejected)} blocked"
    raw_tokens = sum(max(1, ev.tokens) for ev in state.events)
    digest_tokens = count_tokens("\n".join([headline, *frontier_items, *pending, *blocked]))
    ratio = 0.0 if raw_tokens == 0 else max(0.0, min(1.0, 1.0 - digest_tokens / raw_tokens))
    return HumanDigest(state.round, headline, frontier_items, pending, blocked, ratio)
