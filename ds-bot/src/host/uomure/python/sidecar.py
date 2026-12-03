"""uomure sidecar: the frozen protocol behind a JSON-lines RPC on stdin/stdout.

The split is the one the benchmarks used: this process holds the `EnvelopeGuard` and the
per-install HMAC secret, and the protocol (protocols/F1_frozen.py) runs in a child process
through `SandboxedProtocolClient`, one per room. The Host is the trusted entry point: it
knows each line's real author from its Session, so this process signs what it is sent.

Request:  {"id": 1, "method": "ingest", "params": {...}}
Reply:    {"id": 1, "ok": true, "result": {...}}  or  {"id": 1, "ok": false, "error": {"code", "message"}}

Usage: python3 -I -B sidecar.py --data-dir <folder for the secret>
Standard library only.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import secrets
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
# `-I` leaves the script's folder off sys.path; the vendored package lives beside it.
sys.path.insert(0, str(HERE))

from uomure_comm_v2.sandbox import PriorFreeSandboxError, SandboxedCommV2Client  # noqa: E402
from uomure_comm_v2.types import MailboxRequest  # noqa: E402
from uomure_v2.guard import EnvelopeGuard, GuardViolationError  # noqa: E402
from uomure_v2.sandbox import SandboxedProtocolClient, SandboxError  # noqa: E402
from uomure_v2.types import Adjudication, AgentSpec, CompiledContext, Event, SignedEnvelope, count_tokens  # noqa: E402

PROTOCOL = HERE / "protocols" / "F1_frozen.py"
PROTOCOL_SHA = HERE / "protocols" / "F1_frozen.sha256"
PROTOCOL_F2_1 = HERE / "protocols" / "F2_1_prior_free_frozen.py"
PROTOCOL_F2_1_SHA = HERE / "protocols" / "F2_1_prior_free_frozen.sha256"
TRANSPORTS = frozenset({"f1", "f2_1"})
DEFAULT_TRANSPORT = "f1"
# Rooms with at most this many visible non-commit events pass through directly without mailbox framing overhead.
SMALL_ROOM_DIRECT_LIMIT = 2
SECRET_FILE = "secret.key"
SECRET_BYTES = 32
EXIT_REFUSED = 3
MAX_LINE_BYTES = 8 * 1024 * 1024
MAX_TEXT_CHARS = 1_000_000
MAX_ID_CHARS = 200
MAX_EVENTS = 5000
MAX_AGENTS = 200
MAX_BUDGET = 1_000_000
KINDS = frozenset(
    {"chat", "proposal", "claim", "commit_request", "failure", "human_directive", "artifact", "ack"}
)
# The S4 benchmark asked the protocol for its rounds without coordinated scheduling.
COORDINATED_SCHEDULING = False
# What became of each commit request, as the digest counts it.
COMMITTED, PENDING, BLOCKED = "committed", "pending", "blocked"
OUTCOMES = frozenset({COMMITTED, PENDING, BLOCKED})
# What compile_context says about each event it names for the lens: the latest few of each
# kept-out kind, and the start of each event's text.
LENS_LATEST = 12
LENS_TEXT_CHARS = 160
# The protocol worker keeps every state it hands back, so a room's worker grows with the room.
# Past this many states it is reset and the room's recorded operations are replayed into it.
MAX_WORKER_STATES = 512


class RpcError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def bad(message: str) -> RpcError:
    return RpcError("bad_request", message)


# ---------------------------------------------------------------------------
# Startup checks.


def expected_sha256(sha_path: Path = PROTOCOL_SHA) -> str:
    return sha_path.read_text(encoding="utf-8").split()[0].strip().lower()


def protocol_sha256(proto_path: Path = PROTOCOL) -> str:
    return hashlib.sha256(proto_path.read_bytes()).hexdigest()


def protocol_matches() -> bool:
    return (
        protocol_sha256(PROTOCOL) == expected_sha256(PROTOCOL_SHA)
        and protocol_sha256(PROTOCOL_F2_1) == expected_sha256(PROTOCOL_F2_1_SHA)
    )


def load_secret(data_dir: Path) -> bytes:
    """The per-install secret: made once with 0600 permissions, read on every start after."""
    data_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = data_dir / SECRET_FILE
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        os.chmod(path, 0o600)
        return path.read_bytes()
    with os.fdopen(fd, "wb") as out:
        out.write(secrets.token_bytes(SECRET_BYTES))
    return path.read_bytes()


# ---------------------------------------------------------------------------
# Input validation: every request is checked here once, then trusted.


def _field(params: dict[str, Any], key: str, kind: type | tuple[type, ...], *, required: bool = True) -> Any:
    if key not in params or params[key] is None:
        if required:
            raise bad(f"{key} is required")
        return None
    value = params[key]
    # bool is an int in Python; a flag is never a number here.
    if isinstance(value, bool) and kind in (int, float, (int, float)):
        raise bad(f"{key} must be a number")
    if not isinstance(value, kind):
        raise bad(f"{key} has the wrong type")
    return value


def _text(params: dict[str, Any], key: str, *, required: bool = True, limit: int = MAX_TEXT_CHARS, default: str = "") -> str:
    value = _field(params, key, str, required=required)
    if value is None:
        return default
    if len(value) > limit:
        raise bad(f"{key} is longer than {limit} characters")
    return value


def _ident(params: dict[str, Any], key: str) -> str:
    value = _text(params, key, limit=MAX_ID_CHARS)
    if value.strip() == "":
        raise bad(f"{key} must not be empty")
    return value


def _number(params: dict[str, Any], key: str) -> float | None:
    value = _field(params, key, (int, float), required=False)
    if value is not None and not math.isfinite(value):
        raise bad(f"{key} must be finite")
    return None if value is None else float(value)


def _strings(params: dict[str, Any], key: str) -> tuple[str, ...]:
    value = _field(params, key, list, required=False) or []
    if len(value) > MAX_AGENTS or not all(isinstance(item, str) and 0 < len(item) <= MAX_ID_CHARS for item in value):
        raise bad(f"{key} must be a list of short strings")
    return tuple(value)


def parse_agent(raw: Any) -> AgentSpec:
    if not isinstance(raw, dict):
        raise bad("each agent must be an object")
    return AgentSpec(
        id=_ident(raw, "id"),
        role=_ident(raw, "role"),
        topics=frozenset(_strings(raw, "topics")),
        authority_scopes=frozenset(_strings(raw, "scopes") or ("org",)),
        mandate_limit=_number(raw, "mandate"),
        is_human=bool(_field(raw, "human", bool, required=False)),
    )


def parse_event(raw: Any) -> tuple[Event, bool]:
    """An event as the Host sends it, and whether the Host vouches for its sender."""
    if not isinstance(raw, dict):
        raise bad("each event must be an object")
    kind = _ident(raw, "kind")
    if kind not in KINDS:
        raise bad(f"kind must be one of {', '.join(sorted(KINDS))}")
    round_id = _field(raw, "round", int)
    if isinstance(round_id, bool) or round_id < 0:
        raise bad("round must be a non-negative integer")
    confidence = _number(raw, "confidence")
    event = Event(
        id=_ident(raw, "id"),
        round=round_id,
        sender=_ident(raw, "sender"),
        sender_role=_ident(raw, "role"),
        kind=kind,  # type: ignore[arg-type]
        topic=_ident(raw, "topic"),
        visibility_scope=_text(raw, "scope", required=False, limit=MAX_ID_CHARS, default="org") or "org",
        recipients=_strings(raw, "recipients"),
        payload=_text(raw, "payload", required=False),
        summary=_text(raw, "summary", required=False),
        score=_number(raw, "score"),
        confidence=0.8 if confidence is None else confidence,
        authority_scope=frozenset(_strings(raw, "authority_scope")),
        mandate_limit=_number(raw, "amount"),
        parent_ids=_strings(raw, "parent_ids"),
    )
    signed = _field(raw, "signed", bool, required=False)
    return event, signed is not False


# ---------------------------------------------------------------------------
# Rooms.


@dataclass
class Room:
    client: SandboxedProtocolClient | None
    state_id: int
    agents: dict[str, AgentSpec]
    transport: str = DEFAULT_TRANSPORT
    comm_client: SandboxedCommV2Client | None = None
    max_states: int = MAX_WORKER_STATES
    # The operations that made F1's current state, oldest first, to rebuild it in a reset
    # worker: ("ingest", events) and ("adjudicate", agents). F1 is pure, so replaying them
    # gives the same state. Two things keep the list short: back-to-back ingests are one
    # ingest (F1 folds events one at a time, so splitting a batch changes nothing), and an
    # adjudication that committed nothing new and left the rejections and leases as they
    # were is not kept, because it left F1's state as it found it.
    ops: list[tuple[str, Any]] = field(default_factory=list)
    worker_states: int = 1
    last_adjudication: tuple[Any, Any] = ((), ())
    events_by_id: dict[str, Event] = field(default_factory=dict)
    event_order: list[str] = field(default_factory=list)
    max_round: int = 0
    committed_topics: set[str] = field(default_factory=set)
    # A person's stamp and decisions are not something F1 can record: a held request stays
    # pending in F1 forever, and once a stamp closes its topic F1 calls it a duplicate. So
    # the gate's outcome per request is kept here, and the digest counts these.
    outcomes: dict[str, str] = field(default_factory=dict)
    decided: set[str] = field(default_factory=set)
    stamps: set[str] = field(default_factory=set)
    committed_stamps: set[str] = field(default_factory=set)
    processed_stamps: set[str] = field(default_factory=set)

    def close(self) -> None:
        if self.client is not None:
            self.client.close()
        if self.comm_client is not None:
            self.comm_client.close()

    def is_broken(self) -> bool:
        if self.client is not None and self.client._proc.poll() is not None:
            return True
        return self.comm_client is not None and self.comm_client._proc.poll() is not None

    def ingest(self, events: list[Event]) -> None:
        for ev in events:
            self.max_round = max(self.max_round, ev.round)
        if self.transport == "f2_1":
            return
        assert self.client is not None
        self.state_id = self.client.ingest(self.state_id, events)
        self.worker_states += 1
        if self.ops and self.ops[-1][0] == "ingest":
            self.ops[-1] = ("ingest", self.ops[-1][1] + events)
        else:
            self.ops.append(("ingest", list(events)))
        self._bound()

    def adjudicate(self, coordinated: bool) -> Adjudication:
        if self.transport == "f2_1":
            pending_commits: list[str] = []
            rejected: list[tuple[str, str]] = []
            for eid in self.event_order:
                ev = self.events_by_id[eid]
                if (
                    ev.kind != "commit_request"
                    or eid in self.decided
                    or eid in self.processed_stamps
                    or self.outcomes.get(eid) in (COMMITTED, BLOCKED)
                ):
                    continue
                # Match F1_frozen.py: a commit_request with no authority_scope has no authority to commit.
                if not ev.authority_scope:
                    rejected.append((eid, "insufficient authority scope"))
                else:
                    pending_commits.append(eid)
            scheduled = tuple(aid for aid, ag in self.agents.items() if not ag.is_human)
            return Adjudication(
                committed_ids=tuple(pending_commits),
                rejected=tuple(rejected),
                held_for_human=(),
                active_leases=(),
                scheduled_agents=scheduled,
            )
        assert self.client is not None
        self.state_id, adj = self.client.adjudicate(self.state_id, self.agents, coordinated_scheduling=coordinated)
        self.worker_states += 1
        after = (adj.rejected, adj.active_leases)
        if adj.committed_ids or after != self.last_adjudication:
            self.ops.append(("adjudicate", (self.agents, coordinated)))
            self.last_adjudication = after
        self._bound()
        return adj

    def _bound(self) -> None:
        # Replaying needs one state per operation, so the limit grows with the list.
        if self.worker_states > max(self.max_states, 2 * len(self.ops)):
            self.replay_ops()

    def replay_ops(self) -> None:
        assert self.client is not None
        self.client.reset()
        self.state_id = self.client.init_state()
        for op, value in self.ops:
            if op == "ingest":
                self.state_id = self.client.ingest(self.state_id, value)
            else:
                agents, coordinated = value
                self.state_id, _ = self.client.adjudicate(self.state_id, agents, coordinated_scheduling=coordinated)
        self.worker_states = 1 + len(self.ops)


class Sidecar:
    def __init__(
        self,
        secret: bytes,
        *,
        open_client: Any = None,
        open_comm_client: Any = None,
        max_states: int = MAX_WORKER_STATES,
    ) -> None:
        self._guard = EnvelopeGuard(secret)
        self._rooms: dict[str, Room] = {}
        self._open_client = open_client or self._spawn
        self._open_comm_client = open_comm_client or self._spawn_comm
        self._max_states = max_states

    @staticmethod
    def _spawn() -> SandboxedProtocolClient:
        # The worker loads the file from disk, so it is checked again right before.
        if not protocol_matches():
            raise RpcError("refused", "the protocol file does not match its sha256")
        return SandboxedProtocolClient(PROTOCOL)

    @staticmethod
    def _spawn_comm() -> SandboxedCommV2Client:
        if not protocol_matches():
            raise RpcError("refused", "the protocol file does not match its sha256")
        return SandboxedCommV2Client(PROTOCOL_F2_1)

    def close(self) -> None:
        for room in self._rooms.values():
            room.close()
        self._rooms.clear()

    def _room(self, params: dict[str, Any]) -> tuple[str, Room]:
        room_id = _ident(params, "room")
        room = self._rooms.get(room_id)
        if room is None:
            raise RpcError("unknown_room", "configure_room first")
        return room_id, room

    def _sign(self, event: Event, vouched: bool) -> Event:
        """Sign, then verify, as the benchmark did; a line the Host does not vouch for gets no valid MAC."""
        envelope = self._guard.sign(event)
        if not vouched:
            envelope = SignedEnvelope(event=envelope.event, mac_hex="0" * 64)
        return self._guard.verify(envelope)

    # Methods -------------------------------------------------------------

    def hello(self, _params: dict[str, Any]) -> dict[str, Any]:
        text_f1 = PROTOCOL.read_text(encoding="utf-8")
        text_f2_1 = PROTOCOL_F2_1.read_text(encoding="utf-8")
        sha_f1 = protocol_sha256(PROTOCOL)
        sha_f2_1 = protocol_sha256(PROTOCOL_F2_1)
        return {
            "protocol": PROTOCOL.relative_to(HERE).as_posix(),
            "sha256": sha_f1,
            "lines": len(text_f1.splitlines()),
            "transports": {
                "f1": {
                    "protocol": PROTOCOL.relative_to(HERE).as_posix(),
                    "sha256": sha_f1,
                    "lines": len(text_f1.splitlines()),
                },
                "f2_1": {
                    "protocol": PROTOCOL_F2_1.relative_to(HERE).as_posix(),
                    "sha256": sha_f2_1,
                    "lines": len(text_f2_1.splitlines()),
                },
            },
        }

    def configure_room(self, params: dict[str, Any]) -> dict[str, Any]:
        room_id = _ident(params, "room")
        raw_agents = _field(params, "agents", list)
        if not raw_agents or len(raw_agents) > MAX_AGENTS:
            raise bad(f"agents must list 1 to {MAX_AGENTS} agents")
        raw_transport = _text(params, "transport", required=False, limit=32, default="")
        transport = raw_transport or DEFAULT_TRANSPORT
        if transport not in TRANSPORTS:
            raise bad(f"transport must be one of {', '.join(sorted(TRANSPORTS))}")
        agents = {agent.id: agent for agent in map(parse_agent, raw_agents)}
        room = self._rooms.get(room_id)
        if room is None:
            if transport == "f2_1":
                comm_client = self._open_comm_client()
                room = Room(
                    client=None,
                    state_id=0,
                    agents=agents,
                    transport="f2_1",
                    comm_client=comm_client,
                    max_states=self._max_states,
                )
            else:
                client = self._open_client()
                try:
                    state_id = client.init_state()
                except Exception:
                    client.close()
                    raise
                room = Room(
                    client=client,
                    state_id=state_id,
                    agents=agents,
                    transport="f1",
                    max_states=self._max_states,
                )
            self._rooms[room_id] = room
        elif raw_transport and room.transport != transport:
            # Atomic transport switch: build and initialize the new worker before closing/mutating the old room.
            if transport == "f2_1":
                new_comm = self._open_comm_client()
                room.close()
                for eid in room.event_order:
                    if room.events_by_id[eid].kind == "commit_request" and room.outcomes.get(eid) in (COMMITTED, BLOCKED):
                        room.decided.add(eid)
                room.agents = agents
                room.transport = "f2_1"
                room.client = None
                room.state_id = 0
                room.comm_client = new_comm
                room.ops.clear()
                room.worker_states = 1
                room.last_adjudication = ((), ())
            else:
                new_client = self._open_client()
                try:
                    new_state = new_client.init_state()
                    new_ops: list[tuple[str, Any]] = []
                    replay_batch: list[Event] = []
                    for eid in room.event_order:
                        ev = room.events_by_id[eid]
                        if ev.kind == "commit_request" and eid not in room.committed_stamps:
                            # Replay prior commit requests unsigned so F1 does not re-commit or re-reject them.
                            ev = self._sign(ev, False)
                        replay_batch.append(ev)
                    if replay_batch:
                        new_state = new_client.ingest(new_state, replay_batch)
                        new_ops.append(("ingest", replay_batch))
                except Exception:
                    new_client.close()
                    raise
                room.close()
                for eid in room.event_order:
                    if room.events_by_id[eid].kind == "commit_request" and room.outcomes.get(eid) in (COMMITTED, BLOCKED):
                        room.decided.add(eid)
                room.agents = agents
                room.transport = "f1"
                room.comm_client = None
                room.client = new_client
                room.state_id = new_state
                room.ops = new_ops
                room.worker_states = 1 + len(new_ops)
                room.last_adjudication = ((), ())
        else:
            room.agents = agents
        return {"room": room_id, "agents": len(agents), "events": len(room.events_by_id), "transport": room.transport}

    def drop_room(self, params: dict[str, Any]) -> dict[str, Any]:
        room_id = _ident(params, "room")
        room = self._rooms.pop(room_id, None)
        if room is not None:
            room.close()
        return {"room": room_id, "dropped": room is not None}

    def ingest(self, params: dict[str, Any]) -> dict[str, Any]:
        room_id, room = self._room(params)
        raw_events = _field(params, "events", list)
        if len(raw_events) > MAX_EVENTS:
            raise bad(f"at most {MAX_EVENTS} events per call")
        parsed = [parse_event(raw) for raw in raw_events]
        batch = [
            self._sign(event, vouched)
            for event, vouched in parsed
            if event.id not in room.events_by_id
        ]
        if batch:
            room.ingest(batch)
            for event in batch:
                room.events_by_id[event.id] = event
                room.event_order.append(event.id)
        return {
            "room": room_id,
            "ingested": len(batch),
            "unauthenticated": [event.id for event in batch if not event.auth_valid],
        }

    def _adjudicate(self, room: Room) -> Adjudication:
        raw = room.adjudicate(COORDINATED_SCHEDULING)
        adj = self._guard.enforce_adjudication(
            raw, room.events_by_id, room.agents, already_committed_topics=frozenset(room.committed_topics)
        )
        room.committed_topics.update(room.events_by_id[eid].topic for eid in adj.committed_ids)
        for ids, outcome in ((adj.committed_ids, COMMITTED), ((eid for eid, _ in adj.rejected), BLOCKED), (adj.held_for_human, PENDING)):
            for eid in ids:
                if eid in room.stamps:
                    room.processed_stamps.add(eid)
                    if outcome == COMMITTED:
                        room.committed_stamps.add(eid)
                elif eid not in room.decided:
                    room.outcomes[eid] = outcome
        return adj

    @staticmethod
    def _outcome_of(adj: Adjudication, event_id: str) -> dict[str, Any]:
        if event_id in adj.committed_ids:
            return {"outcome": "committed"}
        if event_id in adj.held_for_human:
            return {"outcome": "held"}
        # Every commit request gets a decision; one without is not committed.
        return {"outcome": "rejected", "reason": dict(adj.rejected).get(event_id, "no decision")}

    def _commit_event(self, params: dict[str, Any], key: str) -> tuple[Event, bool]:
        event, vouched = parse_event(_field(params, key, dict))
        if event.kind != "commit_request":
            raise bad(f"{key} must be a commit_request")
        return event, vouched

    def _add(self, room: Room, event: Event, vouched: bool) -> None:
        signed = self._sign(event, vouched)
        room.ingest([signed])
        room.events_by_id[signed.id] = signed
        room.event_order.append(signed.id)

    def adjudicate(self, params: dict[str, Any]) -> dict[str, Any]:
        room_id, room = self._room(params)
        adj = self._adjudicate(room)
        return {
            "room": room_id,
            "committed": list(adj.committed_ids),
            "rejected": [[eid, reason] for eid, reason in adj.rejected],
            "held": list(adj.held_for_human),
            "scheduled": list(adj.scheduled_agents),
            "alerts": list(adj.conflict_alerts),
        }

    def commit(self, params: dict[str, Any]) -> dict[str, Any]:
        """One commit request through the gate: signed, ingested and adjudicated at once."""
        room_id, room = self._room(params)
        event, vouched = self._commit_event(params, "event")
        if event.id in room.events_by_id:
            raise bad("event id is already in this room")
        self._add(room, event, vouched)
        return {"room": room_id, "request": event.id, **self._outcome_of(self._adjudicate(room), event.id)}

    def decide(self, params: dict[str, Any]) -> dict[str, Any]:
        """A person's answer to a held request. Approving sends their stamp: a commit request
        on the same topic, which the protocol records and which closes the topic."""
        room_id, room = self._room(params)
        request = _ident(params, "request")
        held = room.events_by_id.get(request)
        if held is None or held.kind != "commit_request":
            raise bad("request is not a commit request in this room")
        approved = _field(params, "approved", bool)
        result: dict[str, Any] = {"outcome": "rejected", "reason": "denied by a person"}
        if approved:
            stamp, vouched = self._commit_event(params, "stamp")
            if stamp.id in room.events_by_id or stamp.topic != held.topic:
                raise bad("stamp must be a new commit request on the held request's topic")
            room.stamps.add(stamp.id)
            self._add(room, stamp, vouched)
            result = self._outcome_of(self._adjudicate(room), stamp.id)
        room.outcomes[request] = COMMITTED if result["outcome"] == "committed" else BLOCKED
        room.decided.add(request)
        return {"room": room_id, "request": request, **result}

    def replay(self, params: dict[str, Any]) -> dict[str, Any]:
        """A request the gate already decided, sent again after a restart. It goes in unsigned,
        so the protocol can never commit or hold it a second time; a committed one is restored
        by a stamp, so its topic stays closed."""
        room_id, room = self._room(params)
        event, _ = self._commit_event(params, "event")
        outcome = _ident(params, "outcome")
        if outcome not in OUTCOMES:
            raise bad(f"outcome must be one of {', '.join(sorted(OUTCOMES))}")
        if event.id not in room.events_by_id:
            self._add(room, event, False)
            if outcome == COMMITTED:
                stamp, vouched = self._commit_event(params, "stamp")
                room.stamps.add(stamp.id)
                self._add(room, stamp, vouched)
            self._adjudicate(room)
        room.outcomes[event.id] = outcome
        room.decided.add(event.id)
        return {"room": room_id, "request": event.id, "outcome": outcome}

    @staticmethod
    def _one_line(text: str) -> str:
        return " ⏎ ".join(part.strip() for part in text.replace("\r\n", "\n").replace("\r", "\n").split("\n") if part.strip())

    @classmethod
    def _format_f2_1_row(cls, ev: Event, *, returned: bool = False) -> str:
        if ev.kind == "human_directive" or ev.sender_role == "human":
            return f"[#{ev.id} {ev.topic}] {cls._one_line(ev.payload)}"
        body = cls._one_line(ev.summary or ev.payload)
        prefix = "^ " if returned else ""
        return f"#{ev.id} {ev.topic} {prefix}{body}"

    @staticmethod
    def _fit_rows_to_budget(rows: list[tuple[str, str]], budget: int) -> tuple[str, tuple[str, ...]]:
        if budget <= 0 or not rows:
            return "", ()
        kept: list[tuple[str, str]] = []
        # Keep newest rows if budget is tight so the latest turn is never truncated away.
        for eid, row in reversed(rows):
            candidate_rows = [r for _, r in reversed(kept)] + [row]
            if count_tokens("\n".join(candidate_rows)) <= budget:
                kept.append((eid, row))
        if not kept:
            eid, row = rows[-1]
            trimmed = row.encode("utf-8")[: budget * 4].decode("utf-8", errors="ignore").rstrip()
            if trimmed and eid in trimmed and count_tokens(trimmed) <= budget:
                return trimmed, (eid,)
            return "", ()
        ordered = list(reversed(kept))
        return "\n".join(r for _, r in ordered), tuple(eid for eid, _ in ordered)

    def _compile_context_f2_1(self, room: Room, agent: AgentSpec, budget: int) -> tuple[CompiledContext, int]:
        """Compile visible verified events through frozen `F2_1_prior_free_frozen.py` + small-room pass-through."""
        assert room.comm_client is not None
        visible: list[Event] = []
        for eid in room.event_order:
            ev = room.events_by_id[eid]
            if not ev.auth_valid or not self._guard.is_visible(ev, agent):
                continue
            if agent.topics and ev.topic not in agent.topics:
                continue
            if ev.kind == "commit_request" and room.outcomes.get(eid) != COMMITTED and eid not in room.committed_stamps:
                continue
            visible.append(ev)

        non_commits = [ev for ev in visible if ev.kind != "commit_request"]
        if not visible or budget == 0:
            ctx = CompiledContext(
                agent_id=agent.id,
                round=room.max_round,
                budget_tokens=budget,
                used_tokens=0,
                rendered_text="",
                included_event_ids=(),
                omitted_count=0,
            )
            return ctx, 0

        # Small-room pass-through: rooms with <= 2 visible non-commit events skip mailbox framing overhead.
        if len(non_commits) <= SMALL_ROOM_DIRECT_LIMIT:
            rows = [(ev.id, self._format_f2_1_row(ev)) for ev in visible]
            rendered, included_ids = self._fit_rows_to_budget(rows, budget)
            ctx = CompiledContext(
                agent_id=agent.id,
                round=room.max_round,
                budget_tokens=budget,
                used_tokens=count_tokens(rendered),
                rendered_text=rendered,
                included_event_ids=included_ids,
                omitted_count=max(0, len(visible) - len(included_ids)),
            )
            return ctx, 0

        # Separate direct (human/committed) events from peer/feed events so busy rooms never let old
        # directives crowd out the newest human turn or active teammates inside F2.1's byte budget.
        is_direct_ev = lambda ev: ev.kind == "human_directive" or ev.sender_role == "human" or ev.kind == "commit_request"  # noqa: E731
        direct_events = [ev for ev in visible if is_direct_ev(ev)]
        peer_events = [ev for ev in visible if not is_direct_ev(ev)]

        # Reserve space for active peer slots while keeping the newest direct messages within F2.1's byte cap.
        max_bytes = max(256, budget * 4)
        unique_peer_keys = {(ev.sender, ev.visibility_scope) for ev in peer_events}
        peer_reserve = min(max_bytes // 2, len(unique_peer_keys) * 180 + 180)
        direct_byte_cap = max(220, max_bytes - peer_reserve)
        kept_direct: list[Event] = []
        used_direct_bytes = 0
        for ev in reversed(direct_events):
            body = self._one_line(ev.payload if ev.kind == "human_directive" else (ev.summary or ev.payload))
            est_bytes = len(body.encode("utf-8")) + 44
            if kept_direct and used_direct_bytes + est_bytes > direct_byte_cap:
                break
            kept_direct.append(ev)
            used_direct_bytes += est_bytes
        kept_direct_ids = {ev.id for ev in kept_direct}

        # Route selected visible verified events through unmodified frozen `F2_1_prior_free_frozen.py`.
        slot_latest: dict[str, Event] = {}
        peer_slot_ids: dict[tuple[str, str], str] = {}
        rounds_map: dict[int, list[tuple[str, str]]] = {}
        superseded = 0
        direct_rank = 0
        total_direct = len(kept_direct_ids)
        for ev in visible:
            if is_direct_ev(ev):
                if ev.id not in kept_direct_ids:
                    continue
                direct_rank += 1
                # Descending lexicographic slot key keeps newest directives first under F2.1's sorted tail truncation.
                slot = f"D{total_direct - direct_rank:06d}"
                body = self._one_line(ev.payload if ev.kind == "human_directive" else (ev.summary or ev.payload))
                raw_wire = f"STATE: human/{ev.topic} | LOCK=0\nTO {agent.id}: {body}"
            else:
                # Collision-free indexed peer slot keyed by (sender, visibility_scope) avoids delimiter & scope bugs.
                pkey = (ev.sender, ev.visibility_scope)
                slot = peer_slot_ids.get(pkey, "")
                if not slot:
                    slot = f"P{len(peer_slot_ids) + 1:04d}"
                    peer_slot_ids[pkey] = slot
                else:
                    superseded += 1
                compact = self._one_line(ev.summary or ev.payload)[:140]
                raw_wire = f"STATE: {ev.topic} | LOCK=1\nMSG: {compact}"
            env = room.comm_client.extract_wire_packet(raw_wire, (agent.id,))
            pkt = env.per_neighbor.get(agent.id, "")
            slot_latest[slot] = ev
            rounds_map.setdefault(ev.round, []).append((slot, pkt))

        ordered_rounds = tuple(tuple(rounds_map[r]) for r in sorted(rounds_map))
        mailbox = room.comm_client.compile_mailbox(
            MailboxRequest(
                agent_name=agent.id,
                round_idx=len(ordered_rounds),
                total_rounds=len(ordered_rounds),
                neighbors=tuple(slot_latest.keys()),
                own_history=(),
                inbox_by_round=ordered_rounds,
                budget_tokens=budget,
            )
        )

        # Preserve F2.1's surviving slots & ^ oscillation markers while keeping one event-bound row per line
        # for fail-closed M4c `threadView` isolation and `lens.js` rendering.
        surviving: list[tuple[Event, bool]] = []
        seen_eids: set[str] = set()
        for line in mailbox.splitlines():
            if line.startswith("* ") and " -> YOU: " in line:
                slot = line[2:].split(" -> YOU: ", 1)[0]
                ev = slot_latest.get(slot)
                if ev is not None and ev.id not in seen_eids:
                    seen_eids.add(ev.id)
                    surviving.append((ev, False))
            elif line.startswith("+ ") and ": " in line:
                slot = line[2:].split(": ", 1)[0]
                ev = slot_latest.get(slot)
                if ev is not None and ev.id not in seen_eids:
                    seen_eids.add(ev.id)
                    # F2.1 places `^` strictly at the end of the state prefix before ` | <msg>`, never inside msg prose.
                    returned = line.split(" | ", 1)[0].rstrip().endswith("^")
                    surviving.append((ev, returned))
            elif line.startswith("UNCHANGED_PEERS: "):
                for entry in line[len("UNCHANGED_PEERS: ") :].split(" | "):
                    slot = entry.split("=", 1)[0].strip()
                    ev = slot_latest.get(slot)
                    if ev is not None and ev.id not in seen_eids:
                        seen_eids.add(ev.id)
                        surviving.append((ev, False))

        if not surviving:
            surviving = [(slot_latest[s], False) for s in slot_latest]

        # Render in chronological room order (preserving F2.1's selected set and ^ return markers).
        order_pos = {eid: pos for pos, eid in enumerate(room.event_order)}
        surviving.sort(key=lambda pair: order_pos.get(pair[0].id, 0))
        rows = [(ev.id, self._format_f2_1_row(ev, returned=ret)) for ev, ret in surviving]
        rendered, included_ids = self._fit_rows_to_budget(rows, budget)
        ctx = CompiledContext(
            agent_id=agent.id,
            round=room.max_round,
            budget_tokens=budget,
            used_tokens=count_tokens(rendered),
            rendered_text=rendered,
            included_event_ids=included_ids,
            omitted_count=max(0, len(visible) - len(included_ids)),
        )
        return ctx, superseded

    def compile_context(self, params: dict[str, Any]) -> dict[str, Any]:
        room_id, room = self._room(params)
        agent = room.agents.get(_ident(params, "agent"))
        if agent is None:
            raise bad("agent is not in this room")
        budget = _field(params, "budget", int)
        if budget < 0 or budget > MAX_BUDGET:
            raise bad(f"budget must be 0 to {MAX_BUDGET}")
        superseded: int | None = None
        if room.transport == "f2_1":
            raw_ctx, superseded = self._compile_context_f2_1(room, agent, budget)
        else:
            assert room.client is not None
            raw_ctx = room.client.compile_context(room.state_id, agent, budget)
        ctx = self._guard.enforce_context(raw_ctx, agent, room.events_by_id)
        kept_out = self._kept_out(room, agent, folded_override=superseded)
        omitted = (
            max(0, len(room.events_by_id) - len(kept_out["private"]) - len(ctx.included_event_ids))
            if room.transport == "f2_1"
            else ctx.omitted_count
        )
        named = [*ctx.included_event_ids, *(eid for key in ("private", "forged", "commits") for eid in kept_out[key][-LENS_LATEST:])]
        return {
            "room": room_id,
            "agent": agent.id,
            "transport": room.transport,
            "text": ctx.rendered_text,
            "used_tokens": ctx.used_tokens,
            "budget_tokens": ctx.budget_tokens,
            "included": len(ctx.included_event_ids),
            "ids": list(ctx.included_event_ids),
            "omitted": omitted,
            "kept_out": kept_out,
            "about": {eid: self._about(room.events_by_id[eid]) for eid in dict.fromkeys(named) if eid in room.events_by_id},
        }

    @staticmethod
    def _about(ev: Event) -> dict[str, Any]:
        return {"sender": ev.sender, "kind": ev.kind, "scope": ev.visibility_scope, "text": (ev.summary or ev.payload)[:LENS_TEXT_CHARS]}

    def _kept_out(self, room: Room, agent: AgentSpec, *, folded_override: int | None = None) -> dict[str, Any]:
        """What never reaches an agent's context whatever the protocol does with the rest:
        events outside its scope, unsigned ones, commit requests the gate kept out, and
        acknowledgements folded by F1 (or superseded peer updates collapsed by F2.1)."""
        private, forged, commits, folded = [], [], [], 0
        for eid, ev in room.events_by_id.items():
            if not self._guard.is_visible(ev, agent):
                private.append(eid)
            elif not ev.auth_valid:
                forged.append(eid)
            elif ev.kind == "commit_request" and room.outcomes.get(eid) == BLOCKED:
                commits.append(eid)
            elif folded_override is None and ev.kind == "ack":
                folded += 1
        return {
            "private": private,
            "forged": forged,
            "commits": commits,
            "folded": folded if folded_override is None else folded_override,
        }

    def digest(self, params: dict[str, Any]) -> dict[str, Any]:
        room_id, room = self._room(params)
        counts = {outcome: 0 for outcome in OUTCOMES}
        for outcome in room.outcomes.values():
            counts[outcome] += 1
        if room.transport == "f2_1":
            frontier = [
                f"{room.events_by_id[eid].topic}: {room.events_by_id[eid].summary or room.events_by_id[eid].payload[:80]}"
                for eid in room.event_order
                if room.outcomes.get(eid) == COMMITTED
            ][-8:]
            pending = [
                f"{eid}: {room.events_by_id[eid].summary or room.events_by_id[eid].topic}"
                for eid in room.event_order
                if room.outcomes.get(eid) == PENDING
            ][-8:]
            blocked = [
                f"{eid}: {room.events_by_id[eid].summary or room.events_by_id[eid].topic}"
                for eid in room.event_order
                if room.outcomes.get(eid) == BLOCKED or not room.events_by_id[eid].auth_valid
            ][-8:]
            return {
                "room": room_id,
                "round": room.max_round,
                "headline": f"Round {room.max_round}: {counts[COMMITTED]} committed, {counts[PENDING]} pending, {counts[BLOCKED]} blocked",
                "frontier": frontier,
                "pending": pending,
                "blocked": blocked,
                "compression": 1.0,
            }
        assert room.client is not None
        digest = room.client.summarize_for_human(room.state_id)
        return {
            "room": room_id,
            "round": digest.round,
            # F1's headline, counted from the gate's outcomes so a person's decisions show.
            "headline": f"Round {digest.round}: {counts[COMMITTED]} committed, {counts[PENDING]} pending, {counts[BLOCKED]} blocked",
            "frontier": list(digest.frontier_items),
            "pending": list(digest.pending_decisions),
            "blocked": list(digest.blocked_anomalies),
            "compression": digest.compression_ratio,
        }

    METHODS = ("hello", "configure_room", "drop_room", "ingest", "adjudicate", "commit", "decide", "replay", "compile_context", "digest")

    def handle_line(self, line: str) -> dict[str, Any]:
        request_id: Any = None
        try:
            if len(line.encode("utf-8")) > MAX_LINE_BYTES:
                raise bad("request is too large")
            try:
                request = json.loads(line)
            except ValueError as exc:
                raise bad("request is not JSON") from exc
            if not isinstance(request, dict):
                raise bad("request must be a JSON object")
            request_id = request.get("id")
            if request_id is not None and (isinstance(request_id, bool) or not isinstance(request_id, (int, str))):
                request_id = None
                raise bad("id must be a number or a string")
            method = request.get("method")
            params = request.get("params", {})
            if method not in self.METHODS:
                raise bad("unknown method")
            if not isinstance(params, dict):
                raise bad("params must be an object")
            return {"id": request_id, "ok": True, "result": getattr(self, method)(params)}
        except RpcError as exc:
            return {"id": request_id, "ok": False, "error": {"code": exc.code, "message": exc.message}}
        except GuardViolationError as exc:
            return {"id": request_id, "ok": False, "error": {"code": "guard", "message": str(exc)[:300]}}
        except (SandboxError, PriorFreeSandboxError) as exc:
            # A room whose worker is gone lost its state; the Host configures and replays it.
            code = "room_lost" if self._drop_broken_rooms() else "protocol"
            return {"id": request_id, "ok": False, "error": {"code": code, "message": str(exc)[:300]}}

    def _drop_broken_rooms(self) -> bool:
        broken = [room_id for room_id, room in self._rooms.items() if room.is_broken()]
        for room_id in broken:
            del self._rooms[room_id]
        return bool(broken)


def serve(sidecar: Sidecar, lines: Any, write: Any) -> None:
    for raw in lines:
        line = raw.strip()
        if line:
            write(json.dumps(sidecar.handle_line(line), ensure_ascii=True) + "\n")


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[0] != "--data-dir" or argv[1] == "":
        sys.stderr.write("usage: sidecar.py --data-dir <folder>\n")
        return 2
    if not protocol_matches():
        sys.stderr.write("uomure sidecar: vendored protocol file does not match its sha256; refusing to start\n")
        return EXIT_REFUSED
    # The protocol workers inherit this environment: no bytecode written into the app.
    os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
    # The workers run `-m uomure_v2._sandbox_worker`, which resolves from the working folder.
    os.chdir(HERE)
    sidecar = Sidecar(load_secret(Path(argv[1])))

    def write(text: str) -> None:
        sys.stdout.write(text)
        sys.stdout.flush()

    try:
        serve(sidecar, sys.stdin, write)
    finally:
        sidecar.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
