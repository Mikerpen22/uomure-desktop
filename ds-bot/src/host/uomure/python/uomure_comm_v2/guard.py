"""Frozen `PriorFreeCommGuard` enforcing strict 1-hop locality and compact transport budgets."""

from __future__ import annotations

from uomure_comm_v2.types import OutgoingEnvelope

MAX_MANUAL_TOKENS = 180
MAX_PACKET_TOKENS = 120
MAX_SUMMARY_TOKENS = 96


class PriorFreeGuardError(RuntimeError):
    """Raised when a `uomure_comm_v2` protocol violates locality or budget invariants."""


def approx_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, (len(text.encode("utf-8")) + 3) // 4)


def _trim_tokens(text: str, limit: int) -> str:
    if approx_tokens(text) <= limit:
        return text
    return text.encode("utf-8")[: limit * 4].decode("utf-8", errors="ignore").rstrip()


class PriorFreeCommGuard:
    """Frozen guard wrapping every `uomure_comm_v2` transport protocol hook."""

    def __init__(
        self,
        *,
        max_manual_tokens: int = MAX_MANUAL_TOKENS,
        max_packet_tokens: int = MAX_PACKET_TOKENS,
    ) -> None:
        self._max_manual = max_manual_tokens
        self._max_packet = max_packet_tokens

    def enforce_manual(self, manual: str) -> str:
        if not isinstance(manual, str) or not manual.strip():
            raise PriorFreeGuardError("protocol_manual() must return a non-empty string")
        return _trim_tokens(manual.strip(), self._max_manual)

    def enforce_mailbox(self, rendered: str, budget_tokens: int) -> str:
        if not isinstance(rendered, str):
            raise PriorFreeGuardError("compile_mailbox() must return a str")
        return _trim_tokens(rendered.strip(), max(64, budget_tokens))

    def enforce_outgoing(self, env: OutgoingEnvelope, neighbors: tuple[str, ...]) -> OutgoingEnvelope:
        if not isinstance(env, OutgoingEnvelope):
            raise PriorFreeGuardError("extract_wire_packet() must return OutgoingEnvelope")
        allowed = set(neighbors)
        clean: dict[str, str] = {}
        for nb, pkt in env.per_neighbor.items():
            if nb in allowed:
                s = _trim_tokens(" ".join(str(pkt).split()), self._max_packet)
                if s:
                    clean[nb] = s
        summary = _trim_tokens(" ".join(str(env.own_summary).split()), MAX_SUMMARY_TOKENS)
        return OutgoingEnvelope(per_neighbor=clean, own_summary=summary, is_stable=bool(env.is_stable))
