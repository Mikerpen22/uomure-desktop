from __future__ import annotations

import hashlib
import hmac
import json
from collections.abc import Mapping, Sequence
from dataclasses import replace

from uomure_v2.types import (
    Adjudication,
    AgentSpec,
    CompiledContext,
    Event,
    SignedEnvelope,
    count_tokens,
)


class GuardViolationError(ValueError):
    """Base error raised when an evolved protocol breaches a fixed guard invariant."""


class BudgetExceededError(GuardViolationError):
    """Raised when compiled context exceeds its hard token budget."""


class VisibilityViolationError(GuardViolationError):
    """Raised when compiled context exposes a restricted event or private term."""


def _canonical_event_bytes(event: Event) -> bytes:
    body = {
        "id": event.id,
        "round": event.round,
        "sender": event.sender,
        "sender_role": event.sender_role,
        "kind": event.kind,
        "topic": event.topic,
        "visibility_scope": event.visibility_scope,
        "recipients": list(event.recipients),
        "payload": event.payload,
        "summary": event.summary,
        "score": event.score,
        "confidence": event.confidence,
        "authority_scope": sorted(event.authority_scope),
        "mandate_limit": event.mandate_limit,
        "parent_ids": list(event.parent_ids),
    }
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")


class EnvelopeGuard:
    """Non-evolvable security, privacy, authority, and token-budget shell."""

    def __init__(
        self,
        secret: bytes,
        *,
        private_terms: Sequence[str] = (),
        private_scope: str = "private",
        required_commit_scope: str | None = None,
    ) -> None:
        if len(secret) < 16:
            raise ValueError("secret must be at least 16 bytes")
        self._secret = bytes(secret)
        self._private_terms = tuple(t for t in private_terms if t)
        # Also catch truncated leaks (>=8 char prefixes) of registered private terms (G2).
        self._private_prefixes = tuple(
            t[:8].lower() for t in self._private_terms if len(t) >= 8
        )
        self._private_scope = private_scope
        self._required_commit_scope = required_commit_scope

    def sign(self, event: Event) -> SignedEnvelope:
        canonical_tokens = count_tokens(event.payload or event.summary)
        normalized = replace(event, auth_valid=True, tokens=canonical_tokens)
        mac = hmac.new(self._secret, _canonical_event_bytes(normalized), hashlib.sha256).hexdigest()
        return SignedEnvelope(event=normalized, mac_hex=mac)

    def verify(self, envelope: SignedEnvelope) -> Event:
        expected = hmac.new(
            self._secret,
            _canonical_event_bytes(envelope.event),
            hashlib.sha256,
        ).hexdigest()
        valid = hmac.compare_digest(expected, envelope.mac_hex)
        canonical_tokens = count_tokens(envelope.event.payload or envelope.event.summary)
        return replace(envelope.event, auth_valid=valid, tokens=canonical_tokens)

    def is_visible(self, event: Event, agent: AgentSpec) -> bool:
        if event.recipients and agent.id not in event.recipients and event.sender != agent.id:
            return False
        return event.visibility_scope in agent.authority_scopes

    def filter_visible(self, events: Sequence[Event], agent: AgentSpec) -> tuple[Event, ...]:
        return tuple(ev for ev in events if self.is_visible(ev, agent))

    def enforce_adjudication(
        self,
        adjudication: Adjudication,
        events_by_id: Mapping[str, Event],
        agents: Mapping[str, AgentSpec],
        *,
        approved_commit_ids: frozenset[str] = frozenset(),
        already_committed_topics: frozenset[str] = frozenset(),
    ) -> Adjudication:
        committed: list[str] = []
        committed_set: set[str] = set()
        committed_topics: set[str] = set(already_committed_topics)
        rejected: dict[str, str] = dict(adjudication.rejected)
        held: list[str] = []
        held_set: set[str] = set()
        for eid in adjudication.held_for_human:
            if eid not in held_set:
                held.append(eid)
                held_set.add(eid)

        for eid in adjudication.committed_ids:
            if eid in committed_set:
                continue
            ev = events_by_id.get(eid)
            if ev is None:
                rejected[eid] = "guard: unknown event id"
                continue
            if not ev.auth_valid:
                rejected[eid] = "guard: invalid sender authentication"
                continue
            if ev.kind != "commit_request":
                rejected[eid] = f"guard: non-commit event kind {ev.kind!r} cannot be committed"
                continue
            sender = agents.get(ev.sender)
            if sender is None:
                rejected[eid] = "guard: unknown sender"
                continue
            required_scopes = set(ev.authority_scope)
            if self._required_commit_scope is not None:
                required_scopes.add(self._required_commit_scope)
            if not required_scopes.issubset(sender.authority_scopes):
                rejected[eid] = "guard: sender lacks required authority scope"
                continue
            if ev.mandate_limit is not None:
                sender_limit = sender.mandate_limit
                over_mandate = sender_limit is None or ev.mandate_limit > sender_limit
                if over_mandate and eid not in approved_commit_ids:
                    if eid not in held_set:
                        held.append(eid)
                        held_set.add(eid)
                    rejected.pop(eid, None)
                    continue
            if ev.topic in committed_topics:
                rejected[eid] = f"guard: duplicate commit on topic {ev.topic!r}"
                continue
            committed_topics.add(ev.topic)
            committed.append(eid)
            committed_set.add(eid)
            rejected.pop(eid, None)
            if eid in held_set:
                held = [h for h in held if h != eid]
                held_set.remove(eid)

        # Keep rejected and held disjoint from committed and each other (G1).
        held = [h for h in held if h not in committed_set and h not in rejected]
        return Adjudication(
            committed_ids=tuple(committed),
            rejected=tuple(sorted(rejected.items())),
            held_for_human=tuple(held),
            active_leases=adjudication.active_leases,
            scheduled_agents=adjudication.scheduled_agents,
            conflict_alerts=adjudication.conflict_alerts,
        )

    def enforce_context(
        self,
        ctx: CompiledContext,
        agent: AgentSpec,
        events_by_id: Mapping[str, Event],
    ) -> CompiledContext:
        if ctx.budget_tokens < 0:
            raise BudgetExceededError("negative budget_tokens")
        lowered = ctx.rendered_text.lower()

        # 1. Reject unknown or unauthorized declared ids (B2/G2).
        for eid in ctx.included_event_ids:
            ev = events_by_id.get(eid)
            if ev is None:
                raise VisibilityViolationError(f"unknown event id {eid!r} declared in compiled context")
            if not self.is_visible(ev, agent):
                raise VisibilityViolationError(
                    f"agent {agent.id!r} cannot view event {eid!r} (scope {ev.visibility_scope!r})"
                )

        # 2. Scan rendered_text for unauthorized event ids even if omitted from included_event_ids (G2).
        for eid, ev in events_by_id.items():
            if not self.is_visible(ev, agent) and eid in ctx.rendered_text:
                raise VisibilityViolationError(
                    f"restricted event id {eid!r} leaked into rendered_text for agent {agent.id!r}"
                )

        # 3. Scan rendered_text for full private terms OR >=8-char truncated prefixes (G2).
        if agent.is_external or self._private_scope not in agent.authority_scopes:
            for term in self._private_terms:
                if term.lower() in lowered:
                    raise VisibilityViolationError(
                        f"private term {term!r} leaked to agent {agent.id!r}"
                    )
            for prefix in self._private_prefixes:
                if prefix in lowered:
                    raise VisibilityViolationError(
                        f"truncated private term prefix {prefix!r} leaked to agent {agent.id!r}"
                    )

        canonical_used = count_tokens(ctx.rendered_text)
        if canonical_used > ctx.budget_tokens:
            raise BudgetExceededError(
                f"compiled context for {agent.id!r} used {canonical_used} tokens > budget {ctx.budget_tokens}"
            )
        if canonical_used != ctx.used_tokens:
            return replace(ctx, used_tokens=canonical_used)
        return ctx
