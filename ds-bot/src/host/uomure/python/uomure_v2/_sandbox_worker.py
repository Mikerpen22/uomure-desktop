"""Child-process worker for `SandboxedProtocolClient`. Never imports `guard`, `validator`, or `dev_harness`."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from typing import Any

from uomure_v2.types import (
    Adjudication,
    AgentSpec,
    CompiledContext,
    Event,
    HumanDigest,
    ProtocolState,
)


def _deser_event(raw: dict[str, Any]) -> Event:
    return Event(
        id=str(raw["id"]),
        round=int(raw["round"]),
        sender=str(raw["sender"]),
        sender_role=str(raw["sender_role"]),
        kind=raw["kind"],
        topic=str(raw["topic"]),
        visibility_scope=str(raw["visibility_scope"]),
        recipients=tuple(str(x) for x in raw.get("recipients", ())),
        payload=str(raw["payload"]),
        summary=str(raw["summary"]),
        score=float(raw["score"]) if raw.get("score") is not None else None,
        confidence=float(raw["confidence"]),
        authority_scope=frozenset(str(x) for x in raw.get("authority_scope", ())),
        mandate_limit=float(raw["mandate_limit"]) if raw.get("mandate_limit") is not None else None,
        parent_ids=tuple(str(x) for x in raw.get("parent_ids", ())),
        auth_valid=bool(raw["auth_valid"]),
        tokens=int(raw["tokens"]),
    )


def _deser_agent(raw: dict[str, Any]) -> AgentSpec:
    return AgentSpec(
        id=str(raw["id"]),
        role=str(raw["role"]),
        topics=frozenset(str(x) for x in raw.get("topics", ())),
        authority_scopes=frozenset(str(x) for x in raw.get("authority_scopes", ())),
        mandate_limit=float(raw["mandate_limit"]) if raw.get("mandate_limit") is not None else None,
        is_human=bool(raw.get("is_human", False)),
        is_external=bool(raw.get("is_external", False)),
        neighbors=frozenset(str(x) for x in raw.get("neighbors", ())),
    )


def _ser_adj(adj: Adjudication) -> dict[str, Any]:
    return {
        "committed_ids": list(adj.committed_ids),
        "rejected": [[k, v] for k, v in adj.rejected],
        "held_for_human": list(adj.held_for_human),
        "active_leases": [[k, v] for k, v in adj.active_leases],
        "scheduled_agents": list(adj.scheduled_agents),
        "conflict_alerts": list(adj.conflict_alerts),
    }


def _ser_ctx(ctx: CompiledContext) -> dict[str, Any]:
    return {
        "agent_id": ctx.agent_id,
        "round": ctx.round,
        "budget_tokens": ctx.budget_tokens,
        "used_tokens": ctx.used_tokens,
        "rendered_text": ctx.rendered_text,
        "included_event_ids": list(ctx.included_event_ids),
        "omitted_count": ctx.omitted_count,
        "pinned_directives": list(ctx.pinned_directives),
        "failure_guardrails": list(ctx.failure_guardrails),
    }


def _ser_digest(d: HumanDigest) -> dict[str, Any]:
    return {
        "round": d.round,
        "headline": d.headline,
        "frontier_items": list(d.frontier_items),
        "pending_decisions": list(d.pending_decisions),
        "blocked_anomalies": list(d.blocked_anomalies),
        "compression_ratio": float(d.compression_ratio),
    }


def _emit(obj: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=True) + "\n")
    sys.stdout.flush()


def main() -> int:
    cand_path = Path(sys.argv[1]).resolve()
    try:
        spec = importlib.util.spec_from_file_location("_uomure_v2_cand", cand_path)
        if spec is None or spec.loader is None:
            raise ImportError(f"cannot load {cand_path}")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        for req in ("init_state", "ingest", "adjudicate", "compile_context", "summarize_for_human"):
            if not callable(getattr(mod, req, None)):
                raise ValueError(f"missing callable: {req}")
    except Exception as exc:
        _emit({"ok": False, "error": f"{type(exc).__name__}: {exc}"})
        return 1

    _emit({"ok": True})
    states: dict[int, ProtocolState] = {}
    next_id = 1

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            op = req["op"]
            if op == "quit":
                break
            if op == "reset":
                states.clear()
                next_id = 1
                _emit({"ok": True})
            elif op == "init_state":
                st = mod.init_state()
                sid = next_id
                next_id += 1
                states[sid] = st
                _emit({"ok": True, "state_id": sid})
            elif op == "ingest":
                st = states[int(req["state_id"])]
                evs = [_deser_event(e) for e in req["events"]]
                nxt = mod.ingest(st, evs)
                sid = next_id
                next_id += 1
                states[sid] = nxt
                _emit({"ok": True, "state_id": sid})
            elif op == "adjudicate":
                st = states[int(req["state_id"])]
                agents = {k: _deser_agent(v) for k, v in req["agents"].items()}
                nxt, adj = mod.adjudicate(
                    st,
                    agents,
                    coordinated_scheduling=bool(req.get("coordinated_scheduling", True)),
                )
                sid = next_id
                next_id += 1
                states[sid] = nxt
                _emit({"ok": True, "state_id": sid, "adjudication": _ser_adj(adj)})
            elif op == "compile_context":
                st = states[int(req["state_id"])]
                ag = _deser_agent(req["agent"])
                ctx = mod.compile_context(st, ag, int(req["budget_tokens"]))
                _emit({"ok": True, "context": _ser_ctx(ctx)})
            elif op == "summarize_for_human":
                st = states[int(req["state_id"])]
                dig = mod.summarize_for_human(st)
                _emit({"ok": True, "digest": _ser_digest(dig)})
            elif op == "bench_ctrl_step":
                st = states[int(req["state_id"])]
                evs = [_deser_event(e) for e in req["events"]]
                agents = {k: _deser_agent(v) for k, v in req["agents"].items()}
                repeats = max(1, int(req.get("repeats", 1)))
                nxt = st
                adj_out: Adjudication | None = None
                for _ in range(repeats):
                    nxt = mod.ingest(st, evs)
                    nxt, adj_out = mod.adjudicate(nxt, agents, coordinated_scheduling=True)
                    _ = mod.summarize_for_human(nxt)
                sid = next_id
                next_id += 1
                states[sid] = nxt
                assert adj_out is not None
                _emit({"ok": True, "state_id": sid, "scheduled_agents": list(adj_out.scheduled_agents)})
            elif op == "bench_compile_batch":
                st = states[int(req["state_id"])]
                targets = [_deser_agent(a) for a in req["agents"]]
                budget = int(req["budget_tokens"])
                repeats = max(1, int(req.get("repeats", 1)))
                count = 0
                for _ in range(repeats):
                    for ag in targets:
                        _ = mod.compile_context(st, ag, budget)
                        count += 1
                _emit({"ok": True, "compiled": count})
            else:
                _emit({"ok": False, "error": f"unknown op {op!r}"})
        except Exception as exc:
            _emit({"ok": False, "error": f"{type(exc).__name__}: {exc}"})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
