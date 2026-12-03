# uomure protocol sidecar

The coordination protocol that uomure rooms run, and the process that serves it to the Host.
Licensed under Apache-2.0 (see `LICENSE` here); copyright 2026 the uomure contributors.

## Vendored files

These are copied byte for byte from the uomure research code and are never edited here,
not even with a header, so the app runs exactly the code that was benchmarked. To update
them, copy the new files over and update this list and `F1_frozen.sha256` together.

| File | What it is |
| :--- | :--- |
| `uomure_v2/__init__.py` | The package's exports. It imports `protocol` and `validator` too, so they come along. |
| `uomure_v2/types.py` | The protocol's data types: events, agents, adjudications, compiled contexts, digests. |
| `uomure_v2/guard.py` | `EnvelopeGuard`, the fixed shell around any protocol: HMAC signing, scopes, one commit per topic, mandate limits, context budgets and visibility. |
| `uomure_v2/sandbox.py` | `SandboxedProtocolClient`, which runs a protocol in a child process over JSON lines. |
| `uomure_v2/_sandbox_worker.py` | That child process. It never imports the guard. |
| `uomure_v2/protocol.py` | The hand-written seed protocol the search started from. The sidecar does not run it. |
| `uomure_v2/validator.py` | The research harness's candidate checks. The sidecar does not use it; its fixed test key never signs anything here. |
| `protocols/F1_frozen.py` | F1, the v2.0 evolved protocol the S4 benchmarks measured. |
| `protocols/F1_frozen.sha256` | F1's sha256: `355d9d4ab5000d30d17b86422ce8f35d0d109df622508280d2beeec149ea7897`. |
| `uomure_comm_v2/__init__.py` | Prior-free transport package exports. |
| `uomure_comm_v2/types.py` | Prior-free mailbox, outgoing envelope, and wake DTOs. |
| `uomure_comm_v2/guard.py` | `PriorFreeCommGuard` locality and token-budget shell. |
| `uomure_comm_v2/sandbox.py` | `SandboxedCommV2Client`, running prior-free protocols in an isolated child process. |
| `uomure_comm_v2/_sandbox_worker.py` | Isolated child worker for `uomure_comm_v2` protocols. |
| `protocols/F2_1_prior_free_frozen.py` | F2.1, the evolved prior-free transport (lossless `TO`, delta-state peer indexing, `^` two-step return detector). |
| `protocols/F2_1_prior_free_frozen.sha256` | F2.1's sha256: `82d8c799be9cebfd5f525fde3ebe2dfeb60f34a75f42349647d8b81f02417e32`. |

## Added for uomure desktop

`sidecar.py` holds the guard and a per-install secret, and runs F1 in a child process per
room, the same guard-in-parent and protocol-in-child split the benchmarks used. It speaks
JSON lines on stdin and stdout: `hello`, `configure_room`, `drop_room`, `ingest`,
`adjudicate`, `commit`, `decide`, `replay`, `compile_context` and `digest`. The Host signs
nothing itself; it sends each line with the author it knows from the line's Session, and the
sidecar signs it.

`commit` takes one commit request through the guard and F1 at once. `decide` records a
person's answer to a held request: approving sends their stamp, a commit request on the same
topic that F1 records and that closes the topic. F1 cannot record a person's decision itself
(a held request stays pending in it, and after a stamp it calls the request a duplicate), so
the sidecar keeps each request's gate outcome and the digest's headline counts those.
`replay` restores a decided request after a restart: it goes in unsigned, so F1 can never
commit or hold it again, and a committed one gets a stamp so its topic stays closed.

An agent may name the topics it follows, as the benchmark's agents did. `compile_context`
returns, beside the text, the ids of the events it included and what never reached the
agent: events outside its scopes, unsigned ones, commit requests the gate kept out, and how
many acknowledgements F1 folded, with each named event's sender, kind, scope and the start
of its text, for the panel's lens.

The secret is 32 random bytes in `secret.key` in the folder given with `--data-dir`,
created with 0600 permissions. It is never logged and never sent over the RPC. If
`protocols/F1_frozen.py` does not match `F1_frozen.sha256`, the sidecar exits with code 3
and the Host does not restart it.

Standard library only, Python 3.11 or newer. Tests: `python3 -m unittest discover -s test/uomure`
from `ds-bot`.
