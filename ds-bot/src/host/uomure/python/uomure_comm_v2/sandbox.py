"""Parent-side subprocess RPC client executing `uomure_comm_v2` protocols in isolation."""

from __future__ import annotations

import json
import os
import select
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from uomure_comm_v2.types import MailboxRequest, OutgoingEnvelope, WakeRequest

SRC_ROOT = Path(__file__).resolve().parents[1]
WORKER_SCRIPT = Path(__file__).resolve().with_name("_sandbox_worker.py")


class PriorFreeSandboxError(RuntimeError):
    """Raised when an isolated `uomure_comm_v2` protocol fails, crashes, or times out."""


class SandboxedCommV2Client:
    """Runs one `uomure_comm_v2` protocol module inside a dedicated child Python subprocess."""

    def __init__(self, candidate_path: Path, *, timeout_s: float = 10.0) -> None:
        self._candidate_path = candidate_path.resolve()
        self._timeout_s = timeout_s
        env = {**os.environ, "PYTHONPATH": str(SRC_ROOT), "PYTHONNOUSERSITE": "1"}
        self._proc: subprocess.Popen[str] = subprocess.Popen(
            [sys.executable, "-I", str(WORKER_SCRIPT), str(self._candidate_path)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
            env=env,
        )
        ready = self._read_reply()
        if not ready.get("ok"):
            self.close()
            raise PriorFreeSandboxError(f"candidate load failed: {ready.get('error')}")

    def _read_reply(self) -> dict[str, Any]:
        assert self._proc.stdout is not None
        deadline = time.monotonic() + self._timeout_s
        while True:
            rem = deadline - time.monotonic()
            if rem <= 0:
                self.close()
                raise PriorFreeSandboxError(f"candidate timed out after {self._timeout_s}s")
            rlist, _, _ = select.select([self._proc.stdout], [], [], min(rem, 0.25))
            if rlist:
                line = self._proc.stdout.readline()
                if not line:
                    err = self._proc.stderr.read() if self._proc.stderr else ""
                    self.close()
                    raise PriorFreeSandboxError(f"candidate exited unexpectedly: {err[-300:]}")
                return dict(json.loads(line))
            if self._proc.poll() is not None:
                err = self._proc.stderr.read() if self._proc.stderr else ""
                raise PriorFreeSandboxError(f"candidate crashed (rc={self._proc.returncode}): {err[-300:]}")

    def _rpc(self, payload: dict[str, Any]) -> dict[str, Any]:
        assert self._proc.stdin is not None
        try:
            self._proc.stdin.write(json.dumps(payload, ensure_ascii=True) + "\n")
            self._proc.stdin.flush()
        except BrokenPipeError as exc:
            raise PriorFreeSandboxError("candidate pipe broken") from exc
        reply = self._read_reply()
        if not reply.get("ok"):
            raise PriorFreeSandboxError(str(reply.get("error") or "unknown worker error"))
        return reply

    def protocol_manual(self) -> str:
        return str(self._rpc({"op": "protocol_manual"})["manual"])

    def compile_mailbox(self, req: MailboxRequest) -> str:
        rep = self._rpc(
            {
                "op": "compile_mailbox",
                "req": {
                    "agent_name": req.agent_name,
                    "round_idx": req.round_idx,
                    "total_rounds": req.total_rounds,
                    "neighbors": list(req.neighbors),
                    "own_history": list(req.own_history),
                    "inbox_by_round": [[list(pair) for pair in rd] for rd in req.inbox_by_round],
                    "budget_tokens": req.budget_tokens,
                },
            }
        )
        return str(rep["mailbox"])

    def extract_wire_packet(self, raw_llm_output: str, neighbors: tuple[str, ...]) -> OutgoingEnvelope:
        rep = self._rpc(
            {
                "op": "extract_wire_packet",
                "raw_llm_output": raw_llm_output,
                "neighbors": list(neighbors),
            }
        )
        per_nb = rep.get("per_neighbor") or {}
        return OutgoingEnvelope(
            per_neighbor={str(k): str(v) for k, v in per_nb.items()},
            own_summary=str(rep.get("own_summary") or ""),
            is_stable=bool(rep.get("is_stable", False)),
        )

    def should_wake(self, req: WakeRequest) -> bool:
        rep = self._rpc(
            {
                "op": "should_wake",
                "req": {
                    "round_idx": req.round_idx,
                    "total_rounds": req.total_rounds,
                    "own_is_stable": req.own_is_stable,
                    "prev_inbox": [list(pair) for pair in req.prev_inbox],
                    "curr_inbox": [list(pair) for pair in req.curr_inbox],
                },
            }
        )
        return bool(rep["wake"])

    def close(self) -> None:
        if self._proc.poll() is None:
            try:
                if self._proc.stdin:
                    self._proc.stdin.close()
                self._proc.wait(timeout=2.0)
            except Exception:
                self._proc.kill()
                self._proc.wait(timeout=2.0)

    def __enter__(self) -> SandboxedCommV2Client:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()
