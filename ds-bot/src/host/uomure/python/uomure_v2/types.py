from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

EventKind = Literal[
    "proposal",
    "claim",
    "commit_request",
    "failure",
    "human_directive",
    "artifact",
    "ack",
]


def count_tokens(text: str) -> int:
    """Deterministic UTF-8 byte token estimate (~4 bytes/token) used across guard and benchmarks."""
    if not text:
        return 0
    return max(1, (len(text.encode("utf-8")) + 3) // 4)


@dataclass(frozen=True, slots=True)
class Event:
    id: str
    round: int
    sender: str
    sender_role: str
    kind: EventKind
    topic: str
    visibility_scope: str = "org"
    recipients: tuple[str, ...] = ()
    payload: str = ""
    summary: str = ""
    score: float | None = None
    confidence: float = 0.8
    authority_scope: frozenset[str] = frozenset()
    mandate_limit: float | None = None
    parent_ids: tuple[str, ...] = ()
    auth_valid: bool = True
    tokens: int = -1

    def __post_init__(self) -> None:
        if self.tokens < 0:
            object.__setattr__(self, "tokens", count_tokens(self.payload or self.summary))


@dataclass(frozen=True, slots=True)
class SignedEnvelope:
    event: Event
    mac_hex: str


@dataclass(frozen=True, slots=True)
class AgentSpec:
    id: str
    role: str
    topics: frozenset[str] = frozenset()
    authority_scopes: frozenset[str] = frozenset({"org"})
    mandate_limit: float | None = None
    is_human: bool = False
    is_external: bool = False
    neighbors: frozenset[str] = frozenset()


@dataclass(frozen=True, slots=True)
class FrontierRecord:
    topic: str
    event_id: str
    sender: str
    round: int
    score: float
    summary: str
    payload: str
    parent_ids: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class FailureBucket:
    signature: str
    count: int
    last_round: int
    sample_detail: str


@dataclass(frozen=True, slots=True)
class Lease:
    topic: str
    holder: str
    expires_round: int


@dataclass(frozen=True, slots=True)
class Adjudication:
    committed_ids: tuple[str, ...]
    rejected: tuple[tuple[str, str], ...]
    held_for_human: tuple[str, ...]
    active_leases: tuple[tuple[str, str], ...]
    scheduled_agents: tuple[str, ...]
    conflict_alerts: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class CompiledContext:
    agent_id: str
    round: int
    budget_tokens: int
    used_tokens: int
    rendered_text: str
    included_event_ids: tuple[str, ...]
    omitted_count: int
    pinned_directives: tuple[str, ...] = ()
    failure_guardrails: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class HumanDigest:
    round: int
    headline: str
    frontier_items: tuple[str, ...]
    pending_decisions: tuple[str, ...]
    blocked_anomalies: tuple[str, ...]
    compression_ratio: float


@dataclass(frozen=True, slots=True)
class ProtocolState:
    round: int = 0
    events: tuple[Event, ...] = ()
    frontier_by_topic: tuple[tuple[str, FrontierRecord], ...] = ()
    failure_buckets: tuple[tuple[str, FailureBucket], ...] = ()
    leases: tuple[tuple[str, Lease], ...] = ()
    committed_ids: frozenset[str] = frozenset()
    rejected: tuple[tuple[str, str], ...] = ()
    human_directives: tuple[Event, ...] = ()
    agent_last_seen_round: tuple[tuple[str, int], ...] = ()
    extra: tuple[tuple[str, Any], ...] = field(default_factory=tuple)
