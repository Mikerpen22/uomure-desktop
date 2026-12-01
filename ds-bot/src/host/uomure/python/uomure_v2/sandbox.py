from __future__ import annotations

import json
import os
import subprocess
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from uomure_v2.types import (
    Adjudication,
    AgentSpec,
    CompiledContext,
    Event,
    HumanDigest,
)

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_RPC_TIMEOUT_S = 15.0


def _ser_event(ev: Event) -> dict[str, Any]:
    return {
        "id": ev.id,
        "round": ev.round,
        "sender": ev.sender,
        "sender_role": ev.sender_role,
        "kind": ev.kind,
        "topic": ev.topic,
        "visibility_scope": ev.visibility_scope,
        "recipients": list(ev.recipients),
        "payload": ev.payload,
        "summary": ev.summary,
        "score": ev.score,
        "confidence": ev.confidence,
        "authority_scope": sorted(ev.authority_scope),
        "mandate_limit": ev.mandate_limit,
        "parent_ids": list(ev.parent_ids),
        "auth_valid": ev.auth_valid,
        "tokens": ev.tokens,
    }


def _ser_agent(ag: AgentSpec) -> dict[str, Any]:
    return {
        "id": ag.id,
        "role": ag.role,
        "topics": sorted(ag.topics),
        "authority_scopes": sorted(ag.authority_scopes),
        "mandate_limit": ag.mandate_limit,
        "is_human": ag.is_human,
        "is_external": ag.is_external,
        "neighbors": sorted(ag.neighbors),
    }


def _deser_adjudication(raw: Mapping[str, Any]) -> Adjudication:
    return Adjudication(
        committed_ids=tuple(str(x) for x in raw["committed_ids"]),
        rejected=tuple((str(k), str(v)) for k, v in raw["rejected"]),
        held_for_human=tuple(str(x) for x in raw["held_for_human"]),
        active_leases=tuple((str(k), str(v)) for k, v in raw["active_leases"]),
        scheduled_agents=tuple(str(x) for x in raw["scheduled_agents"]),
        conflict_alerts=tuple(str(x) for x in raw.get("conflict_alerts", ())),
    )


def _deser_context(raw: Mapping[str, Any]) -> CompiledContext:
    return CompiledContext(
        agent_id=str(raw["agent_id"]),
        round=int(raw["round"]),
        budget_tokens=int(raw["budget_tokens"]),
        used_tokens=int(raw["used_tokens"]),
        rendered_text=str(raw["rendered_text"]),
        included_event_ids=tuple(str(x) for x in raw["included_event_ids"]),
        omitted_count=int(raw["omitted_count"]),
        pinned_directives=tuple(str(x) for x in raw.get("pinned_directives", ())),
        failure_guardrails=tuple(str(x) for x in raw.get("failure_guardrails", ())),
    )


def _deser_digest(raw: Mapping[str, Any]) -> HumanDigest:
    return HumanDigest(
        round=int(raw["round"]),
        headline=str(raw["headline"]),
        frontier_items=tuple(str(x) for x in raw["frontier_items"]),
        pending_decisions=tuple(str(x) for x in raw["pending_decisions"]),
        blocked_anomalies=tuple(str(x) for x in raw["blocked_anomalies"]),
        compression_ratio=float(raw["compression_ratio"]),
    )


class SandboxError(RuntimeError):
    """Raised when an isolated candidate subprocess fails, times out, or returns invalid data."""


@dataclass(frozen=True, slots=True)
class LatencyMetrics:
    ctrl_ms_median: float
    compile_ms_median: float


class SandboxedProtocolClient:
    """Runs an untrusted candidate in an isolated child process over JSON-lines RPC (fixes B1).

    The child holds opaque state handles and returns only serialized DTOs; `EnvelopeGuard`,
    `validator`, and scoring stay strictly in the parent process.
    """

    def __init__(self, candidate_path: Path, *, timeout_s: float = DEFAULT_RPC_TIMEOUT_S) -> None:
        self.candidate_path = candidate_path.resolve()
        self.timeout_s = timeout_s
        env = {**os.environ, "PYTHONPATH": str(ROOT / "src"), "PYTHONHASHSEED": "0"}
        self._proc = subprocess.Popen(
            [sys.executable, "-m", "uomure_v2._sandbox_worker", str(self.candidate_path)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
            env=env,
        )
        ready = self._read_line(timeout_s=self.timeout_s)
        if not ready.get("ok"):
            self.close()
            raise SandboxError(f"worker failed to load candidate: {ready.get('error')}")

    def _read_line(self, *, timeout_s: float) -> dict[str, Any]:
        import selectors

        assert self._proc.stdout is not None
        sel = selectors.DefaultSelector()
        sel.register(self._proc.stdout, selectors.EVENT_READ)
        try:
            events = sel.select(timeout=timeout_s)
            if not events:
                self.close()
                raise SandboxError(f"candidate timed out after {timeout_s:.1f}s")
            line = self._proc.stdout.readline()
        finally:
            sel.close()
        if not line:
            err = ""
            if self._proc.stderr is not None:
                try:
                    err = self._proc.stderr.read()[:500]
                except Exception:
                    err = ""
            self.close()
            raise SandboxError(f"candidate worker exited unexpectedly: {err}")
        parsed = json.loads(line)
        if not isinstance(parsed, dict):
            raise SandboxError("worker returned non-dict JSON")
        return parsed

    def _call(self, payload: dict[str, Any], *, timeout_s: float | None = None) -> dict[str, Any]:
        assert self._proc.stdin is not None
        self._proc.stdin.write(json.dumps(payload, ensure_ascii=True) + "\n")
        self._proc.stdin.flush()
        resp = self._read_line(timeout_s=timeout_s if timeout_s is not None else self.timeout_s)
        if not resp.get("ok"):
            raise SandboxError(str(resp.get("error", "unknown worker error")))
        return resp

    def init_state(self) -> int:
        return int(self._call({"op": "init_state"})["state_id"])

    def ingest(self, state_id: int, events: Sequence[Event]) -> int:
        resp = self._call(
            {"op": "ingest", "state_id": state_id, "events": [_ser_event(e) for e in events]}
        )
        return int(resp["state_id"])

    def adjudicate(
        self,
        state_id: int,
        agents: Mapping[str, AgentSpec],
        *,
        coordinated_scheduling: bool = True,
    ) -> tuple[int, Adjudication]:
        resp = self._call(
            {
                "op": "adjudicate",
                "state_id": state_id,
                "agents": {k: _ser_agent(v) for k, v in agents.items()},
                "coordinated_scheduling": coordinated_scheduling,
            }
        )
        return int(resp["state_id"]), _deser_adjudication(resp["adjudication"])

    def compile_context(self, state_id: int, agent: AgentSpec, budget_tokens: int) -> CompiledContext:
        resp = self._call(
            {
                "op": "compile_context",
                "state_id": state_id,
                "agent": _ser_agent(agent),
                "budget_tokens": int(budget_tokens),
            }
        )
        return _deser_context(resp["context"])

    def summarize_for_human(self, state_id: int) -> HumanDigest:
        resp = self._call({"op": "summarize_for_human", "state_id": state_id})
        return _deser_digest(resp["digest"])

    def bench_ctrl_step(
        self,
        state_id: int,
        events: Sequence[Event],
        agents: Mapping[str, AgentSpec],
        *,
        repeats: int = 5,
    ) -> tuple[int, tuple[str, ...], float]:
        import time

        payload = {
            "op": "bench_ctrl_step",
            "state_id": state_id,
            "events": [_ser_event(e) for e in events],
            "agents": {k: _ser_agent(v) for k, v in agents.items()},
            "repeats": repeats,
        }
        t0 = time.perf_counter()
        resp = self._call(payload)
        elapsed_ms = ((time.perf_counter() - t0) * 1000.0) / max(1, repeats)
        return int(resp["state_id"]), tuple(str(x) for x in resp["scheduled_agents"]), elapsed_ms

    def bench_compile_batch(
        self,
        state_id: int,
        targets: Sequence[AgentSpec],
        budget_tokens: int,
        *,
        repeats: int = 4,
    ) -> float:
        import time

        payload = {
            "op": "bench_compile_batch",
            "state_id": state_id,
            "agents": [_ser_agent(a) for a in targets],
            "budget_tokens": int(budget_tokens),
            "repeats": repeats,
        }
        t0 = time.perf_counter()
        resp = self._call(payload)
        compiled = max(1, int(resp["compiled"]))
        return ((time.perf_counter() - t0) * 1000.0) / compiled

    def reset(self) -> None:
        self._call({"op": "reset"})

    def close(self) -> None:
        if self._proc.poll() is None:
            try:
                if self._proc.stdin is not None and not self._proc.stdin.closed:
                    self._proc.stdin.write('{"op":"quit"}\n')
                    self._proc.stdin.flush()
                    self._proc.stdin.close()
                self._proc.wait(timeout=1.0)
            except Exception:
                self._proc.kill()
                self._proc.wait(timeout=1.0)

    def __enter__(self) -> SandboxedProtocolClient:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()
