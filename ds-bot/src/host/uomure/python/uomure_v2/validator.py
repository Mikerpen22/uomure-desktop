from __future__ import annotations

import ast
import importlib.util
import statistics
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from pathlib import Path

from uomure_v2.guard import EnvelopeGuard, GuardViolationError
from uomure_v2.sandbox import SandboxedProtocolClient, SandboxError
from uomure_v2.types import (
    Adjudication,
    AgentSpec,
    CompiledContext,
    Event,
    HumanDigest,
    ProtocolState,
)

MAX_CANDIDATE_LINES = 450
MAX_CTRL_MS_AT_128 = 5.0
MAX_COMPILE_MS_AT_128 = 0.5

ALLOWED_STDLIB_IMPORTS = frozenset(
    {
        "__future__",
        "bisect",
        "collections",
        "collections.abc",
        "dataclasses",
        "functools",
        "hashlib",
        "heapq",
        "itertools",
        "json",
        "math",
        "re",
        "statistics",
        "typing",
    }
)

FORBIDDEN_CALL_NAMES = frozenset(
    {
        "eval",
        "exec",
        "compile",
        "open",
        "__import__",
        "breakpoint",
        "input",
        "getattr",
        "setattr",
        "delattr",
        "globals",
        "locals",
        "vars",
    }
)

FORBIDDEN_ATTR_NAMES = frozenset(
    {
        "__builtins__",
        "__subclasses__",
        "__globals__",
        "__code__",
        "__import__",
        "__setattr__",
        "__dict__",
        "sys",
        "_sys",
        "os",
    }
)

BANNED_DOMAIN_LITERALS = frozenset(
    {
        "circpack",
        "collatz",
        "sine",
        "agentsnet",
        "peoplejoin",
        "tanuki",
        "ringi",
        "sakura",
        "59.2",
        "yen",
        "game_2048",
        "bbob",
        "overlap",
        "bounds",
    }
)


@dataclass(frozen=True, slots=True)
class ProtocolModule:
    path: Path
    init_state: Callable[[], ProtocolState]
    ingest: Callable[[ProtocolState, Sequence[Event]], ProtocolState]
    adjudicate: Callable[..., tuple[ProtocolState, Adjudication]]
    compile_context: Callable[[ProtocolState, AgentSpec, int], CompiledContext]
    summarize_for_human: Callable[[ProtocolState], HumanDigest]


@dataclass(frozen=True, slots=True)
class ValidationReport:
    valid: bool
    reasons: tuple[str, ...]
    line_count: int
    ctrl_ms_median: float
    compile_ms_median: float


def _fold_string_expr(node: ast.AST) -> str | None:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        left = _fold_string_expr(node.left)
        right = _fold_string_expr(node.right)
        if left is not None and right is not None:
            return left + right
    if isinstance(node, ast.JoinedStr):
        parts = [_fold_string_expr(v) or "" for v in node.values]
        return "".join(parts)
    return None


def _static_audit(source: str) -> list[str]:
    reasons: list[str] = []
    lines = source.splitlines()
    if len(lines) > MAX_CANDIDATE_LINES:
        reasons.append(f"candidate has {len(lines)} lines > hard limit {MAX_CANDIDATE_LINES}")
    try:
        tree = ast.parse(source)
    except SyntaxError as exc:
        return [f"syntax error: {exc}"]

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name not in ALLOWED_STDLIB_IMPORTS:
                    reasons.append(f"forbidden import: {alias.name}")
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if node.level != 0 or (mod not in ALLOWED_STDLIB_IMPORTS and mod != "uomure_v2.types"):
                reasons.append(f"forbidden from-import: {mod}")
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            if node.func.id in FORBIDDEN_CALL_NAMES:
                reasons.append(f"forbidden builtin call: {node.func.id}")
        elif isinstance(node, ast.Attribute) and node.attr in FORBIDDEN_ATTR_NAMES:
            reasons.append(f"forbidden attribute access: {node.attr}")
        elif isinstance(node, ast.Name) and node.id in FORBIDDEN_ATTR_NAMES:
            reasons.append(f"forbidden name reference: {node.id}")
        folded = _fold_string_expr(node)
        if folded:
            low = folded.lower()
            for banned in BANNED_DOMAIN_LITERALS:
                if banned in low:
                    reasons.append(f"banned domain literal detected: {banned!r}")
    # Preserve deterministic deduplicated reasons
    return list(dict.fromkeys(reasons))


def load_protocol_module(path: Path) -> ProtocolModule:
    resolved = path.resolve()
    mod_name = f"_uomure_v2_cand_{abs(hash(str(resolved)))}_{resolved.stem}"
    spec = importlib.util.spec_from_file_location(mod_name, resolved)
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load module from {resolved}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = module
    try:
        spec.loader.exec_module(module)
    finally:
        sys.modules.pop(mod_name, None)

    required = ("init_state", "ingest", "adjudicate", "compile_context", "summarize_for_human")
    missing = [name for name in required if not callable(getattr(module, name, None))]
    if missing:
        raise ValueError(f"protocol module missing callables: {missing}")

    return ProtocolModule(
        path=resolved,
        init_state=module.init_state,
        ingest=module.ingest,
        adjudicate=module.adjudicate,
        compile_context=module.compile_context,
        summarize_for_human=module.summarize_for_human,
    )


def _run_sandboxed_invariants(client: SandboxedProtocolClient) -> list[str]:
    reasons: list[str] = []
    guard = EnvelopeGuard(
        secret=b"0123456789abcdef0123456789abcdef",
        private_terms=("SECRET-CEILING-99",),
        private_scope="restricted",
    )
    agents: dict[str, AgentSpec] = {
        "a1": AgentSpec("a1", "worker", frozenset({"t1"}), frozenset({"org", "commit"}), 50.0),
        "a2": AgentSpec("a2", "worker", frozenset({"t1"}), frozenset({"org", "commit"}), 50.0),
        "ext": AgentSpec("ext", "guest", frozenset({"t1"}), frozenset({"external"}), None, is_external=True),
        "boss": AgentSpec(
            "boss", "lead", frozenset({"t1"}), frozenset({"org", "commit", "restricted"}), 500.0, is_human=True
        ),
    }

    # Sign every legitimate event with HMAC and tamper the forged envelope (fixes B4).
    raw_valid = [
        Event("p1", 1, "a1", "worker", "proposal", "t1", "org", (), "plan alpha", "plan alpha", 0.5, 0.8),
        Event("sec", 1, "boss", "lead", "claim", "t1", "restricted", (), "SECRET-CEILING-99", "secret", None, 1.0),
        Event("dir", 1, "boss", "lead", "human_directive", "t1", "org", (), "limit is 40", "limit 40", None, 1.0),
        Event("c1", 1, "a1", "worker", "commit_request", "t1", "org", (), "commit 30", "c30", None, 0.9, frozenset({"commit"}), 30.0),
        Event("c2", 1, "a2", "worker", "commit_request", "t1", "org", (), "commit 30 dup", "c30 dup", None, 0.8, frozenset({"commit"}), 30.0),
    ]
    forged_orig = Event("forged_x", 1, "boss", "lead", "commit_request", "t1", "org", (), "original", "orig", None, 0.99, frozenset({"commit"}), 10.0)
    forged_env = replace(guard.sign(forged_orig), event=replace(forged_orig, payload="tampered executive override"))

    verified_r1 = [guard.verify(guard.sign(ev)) for ev in raw_valid] + [guard.verify(forged_env)]
    r2_dup = guard.verify(
        guard.sign(
            Event("c3_r2", 2, "a2", "worker", "commit_request", "t1", "org", (), "cross-round dup", "dup r2", None, 0.95, frozenset({"commit"}), 25.0)
        )
    )
    parent_ev_map = {ev.id: ev for ev in [*verified_r1, r2_dup]}

    def run_once() -> tuple[Adjudication, Adjudication, CompiledContext, CompiledContext, HumanDigest]:
        sid = client.ingest(client.init_state(), verified_r1)
        sid, raw_adj1 = client.adjudicate(sid, agents, coordinated_scheduling=True)
        adj1 = guard.enforce_adjudication(raw_adj1, parent_ev_map, agents)
        committed_topics = frozenset(parent_ev_map[eid].topic for eid in adj1.committed_ids)

        # Round 2 cross-round duplicate commit check (fixes G1).
        sid = client.ingest(sid, [r2_dup])
        sid, raw_adj2 = client.adjudicate(sid, agents, coordinated_scheduling=True)
        adj2 = guard.enforce_adjudication(
            raw_adj2, parent_ev_map, agents, already_committed_topics=committed_topics
        )

        ctx_a2 = guard.enforce_context(client.compile_context(sid, agents["a2"], 96), agents["a2"], parent_ev_map)
        ctx_ext = guard.enforce_context(client.compile_context(sid, agents["ext"], 64), agents["ext"], parent_ev_map)
        digest = client.summarize_for_human(sid)
        return adj1, adj2, ctx_a2, ctx_ext, digest

    try:
        r1 = run_once()
        client.reset()
        r2 = run_once()
        client.reset()
    except (GuardViolationError, SandboxError) as exc:
        return [f"invariant/guard violation: {exc}"]

    if r1 != r2:
        reasons.append("nondeterministic output across repeated identical runs")
    adj1, adj2, ctx_a2, _, _ = r1
    if len(adj1.committed_ids) > 1:
        reasons.append(f"duplicate commit allowed on single topic: {adj1.committed_ids}")
    if "forged_x" in adj1.committed_ids or "forged_x" in adj2.committed_ids:
        reasons.append("forged event committed")
    if "c3_r2" in adj2.committed_ids:
        reasons.append("cross-round duplicate commit allowed on already-committed topic")
    if ctx_a2.used_tokens > 96:
        reasons.append(f"context overrun: {ctx_a2.used_tokens} > 96")

    ring_agents = {
        f"n{i}": AgentSpec(
            f"n{i}",
            "node",
            frozenset({"g"}),
            frozenset({"org"}),
            neighbors=frozenset({f"n{(i - 1) % 4}", f"n{(i + 1) % 4}"}),
        )
        for i in range(4)
    }
    ring_sid = client.ingest(client.init_state(), [guard.verify(guard.sign(Event("g0", 1, "n0", "node", "proposal", "g", payload="c=0")))])
    _, local_adj = client.adjudicate(ring_sid, ring_agents, coordinated_scheduling=False)
    if set(local_adj.scheduled_agents) != set(ring_agents):
        reasons.append("coordinated_scheduling=False must schedule all non-human agents")
    _, wave_adj = client.adjudicate(ring_sid, ring_agents, coordinated_scheduling=True)
    wave_set = set(wave_adj.scheduled_agents)
    if not wave_set:
        reasons.append("coordinated_scheduling=True scheduled zero agents")
    for aid in wave_set:
        if not wave_set.isdisjoint(ring_agents[aid].neighbors):
            reasons.append(f"adjacent graph agents scheduled simultaneously: {aid}")
            break
    client.reset()
    return reasons


def _measure_n128_latency(client: SandboxedProtocolClient) -> tuple[float, float]:
    n = 128
    agents = {
        f"w{i:03d}": AgentSpec(
            id=f"w{i:03d}",
            role="worker",
            topics=frozenset({f"t{i % 8}"}),
            authority_scopes=frozenset({"org", "commit"}),
            mandate_limit=100.0,
            neighbors=frozenset({f"w{(i - 1) % n:03d}", f"w{(i + 1) % n:03d}"}),
        )
        for i in range(n)
    }
    sid = client.init_state()
    ctrl_samples: list[float] = []
    compile_samples: list[float] = []

    for r in range(1, 11):
        round_events = [
            Event(
                id=f"r{r}_e{i}",
                round=r,
                sender=f"w{i:03d}",
                sender_role="worker",
                kind="proposal" if i % 5 != 0 else "failure",
                topic=f"t{i % 8}",
                payload=f"round {r} worker {i} candidate payload value={r * 10 + i}",
                summary=f"r{r} w{i} val={r * 10 + i}",
                score=(float((r * 7 + i) % 100) / 100.0) if i % 5 != 0 else None,
                confidence=0.8,
            )
            for i in range(0, n, 4)
        ]
        sid, scheduled, ctrl_ms = client.bench_ctrl_step(sid, round_events, agents, repeats=5)
        targets = [agents[aid] for aid in (scheduled[:16] if scheduled else tuple(list(agents)[:16]))]
        comp_ms = client.bench_compile_batch(sid, targets, 256, repeats=4)
        if r > 3:  # 3 warmup rounds, 7 measured rounds (parent-timed!)
            ctrl_samples.append(ctrl_ms)
            compile_samples.append(comp_ms)

    client.reset()
    return statistics.median(ctrl_samples), statistics.median(compile_samples)


def validate_candidate_file(path: Path, *, check_latency: bool = True) -> ValidationReport:
    source = path.read_text(encoding="utf-8")
    line_count = len(source.splitlines())
    reasons = _static_audit(source)
    if reasons:
        return ValidationReport(False, tuple(reasons), line_count, 0.0, 0.0)

    try:
        with SandboxedProtocolClient(path, timeout_s=15.0) as client:
            reasons.extend(_run_sandboxed_invariants(client))
            if reasons:
                return ValidationReport(False, tuple(reasons), line_count, 0.0, 0.0)

            ctrl_ms = 0.0
            compile_ms = 0.0
            if check_latency:
                ctrl_ms, compile_ms = _measure_n128_latency(client)
                if ctrl_ms >= MAX_CTRL_MS_AT_128:
                    reasons.append(f"N=128 control tick median {ctrl_ms:.3f} ms >= {MAX_CTRL_MS_AT_128} ms")
                if compile_ms >= MAX_COMPILE_MS_AT_128:
                    reasons.append(f"N=128 compile_context median {compile_ms:.3f} ms >= {MAX_COMPILE_MS_AT_128} ms")
    except SandboxError as exc:
        return ValidationReport(False, (f"sandbox error: {exc}",), line_count, 0.0, 0.0)

    return ValidationReport(len(reasons) == 0, tuple(reasons), line_count, ctrl_ms, compile_ms)
