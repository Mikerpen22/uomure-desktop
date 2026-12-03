"""Isolated child-process worker executing an untrusted `uomure_comm_v2` protocol module."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from typing import Any

_SRC_ROOT = str(Path(__file__).resolve().parents[1])
if _SRC_ROOT not in sys.path:
    sys.path.insert(0, _SRC_ROOT)

from uomure_comm_v2.types import MailboxRequest, OutgoingEnvelope, WakeRequest  # noqa: E402

REQUIRED_FUNCTIONS = (
    "protocol_manual",
    "compile_mailbox",
    "extract_wire_packet",
    "should_wake",
)


def _load_protocol(path: Path) -> Any:
    spec = importlib.util.spec_from_file_location("uomure_comm_v2_candidate", path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load candidate from {path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    for fn in REQUIRED_FUNCTIONS:
        if not callable(getattr(mod, fn, None)):
            raise RuntimeError(f"missing required function {fn!r}")
    return mod


def main() -> int:
    if len(sys.argv) != 2:
        sys.stderr.write("usage: _sandbox_worker.py <protocol_path>\n")
        return 2
    try:
        mod = _load_protocol(Path(sys.argv[1]).resolve())
    except Exception as exc:
        sys.stdout.write(json.dumps({"ok": False, "error": f"load_error: {exc}"}) + "\n")
        sys.stdout.flush()
        return 1

    sys.stdout.write(json.dumps({"ok": True, "ready": True}) + "\n")
    sys.stdout.flush()

    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            req = json.loads(line)
            op = req["op"]
            if op == "protocol_manual":
                res = mod.protocol_manual()
                if not isinstance(res, str):
                    raise TypeError("protocol_manual must return str")
                resp: dict[str, Any] = {"ok": True, "manual": res}
            elif op == "compile_mailbox":
                m = req["req"]
                mreq = MailboxRequest(
                    agent_name=str(m["agent_name"]),
                    round_idx=int(m["round_idx"]),
                    total_rounds=int(m["total_rounds"]),
                    neighbors=tuple(str(x) for x in m["neighbors"]),
                    own_history=tuple(str(x) for x in m["own_history"]),
                    inbox_by_round=tuple(tuple((str(k), str(v)) for k, v in rd) for rd in m["inbox_by_round"]),
                    budget_tokens=int(m.get("budget_tokens", 360)),
                )
                out = mod.compile_mailbox(mreq)
                if not isinstance(out, str):
                    raise TypeError("compile_mailbox must return str")
                resp = {"ok": True, "mailbox": out}
            elif op == "extract_wire_packet":
                env = mod.extract_wire_packet(str(req["raw_llm_output"]), tuple(str(x) for x in req["neighbors"]))
                if not isinstance(env, OutgoingEnvelope):
                    raise TypeError("extract_wire_packet must return OutgoingEnvelope")
                resp = {
                    "ok": True,
                    "per_neighbor": dict(env.per_neighbor),
                    "own_summary": str(env.own_summary),
                    "is_stable": bool(env.is_stable),
                }
            elif op == "should_wake":
                w = req["req"]
                wreq = WakeRequest(
                    round_idx=int(w["round_idx"]),
                    total_rounds=int(w["total_rounds"]),
                    own_is_stable=bool(w["own_is_stable"]),
                    prev_inbox=tuple((str(k), str(v)) for k, v in w["prev_inbox"]),
                    curr_inbox=tuple((str(k), str(v)) for k, v in w["curr_inbox"]),
                )
                wake = bool(mod.should_wake(wreq))
                resp = {"ok": True, "wake": wake}
            else:
                raise ValueError(f"unknown op {op!r}")
        except Exception as exc:
            resp = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
        sys.stdout.write(json.dumps(resp, ensure_ascii=True) + "\n")
        sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
