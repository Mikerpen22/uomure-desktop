"""Task-agnostic, prior-free data contracts for `uomure_comm_v2`."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class MailboxRequest:
    """Strictly 1-hop local communication history (ZERO task info, ZERO numeric IDs)."""

    agent_name: str
    round_idx: int
    total_rounds: int
    neighbors: tuple[str, ...]
    own_history: tuple[str, ...]
    inbox_by_round: tuple[tuple[tuple[str, str], ...], ...]
    budget_tokens: int = 360


@dataclass(frozen=True)
class OutgoingEnvelope:
    """Extracted 1-hop outgoing wire packets (state plane + negotiation plane)."""

    per_neighbor: dict[str, str]
    own_summary: str
    is_stable: bool = False


@dataclass(frozen=True)
class WakeRequest:
    """Strictly local wake decision input (no task info)."""

    round_idx: int
    total_rounds: int
    own_is_stable: bool
    prev_inbox: tuple[tuple[str, str], ...]
    curr_inbox: tuple[tuple[str, str], ...]
