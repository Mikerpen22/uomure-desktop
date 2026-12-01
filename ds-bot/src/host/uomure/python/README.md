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
| `protocols/F1_frozen.py` | F1, the evolved protocol the benchmarks measured, which the sidecar runs. |
| `protocols/F1_frozen.sha256` | F1's sha256: `355d9d4ab5000d30d17b86422ce8f35d0d109df622508280d2beeec149ea7897`. |

## Added for uomure desktop

`sidecar.py` holds the guard and a per-install secret, and runs F1 in a child process per
room, the same guard-in-parent and protocol-in-child split the benchmarks used. It speaks
JSON lines on stdin and stdout: `hello`, `configure_room`, `drop_room`, `ingest`,
`adjudicate`, `compile_context` and `digest`. The Host signs nothing itself; it sends
each line with the author it knows from the line's Session, and the sidecar signs it.

The secret is 32 random bytes in `secret.key` in the folder given with `--data-dir`,
created with 0600 permissions. It is never logged and never sent over the RPC. If
`protocols/F1_frozen.py` does not match `F1_frozen.sha256`, the sidecar exits with code 3
and the Host does not restart it.

Standard library only, Python 3.11 or newer. Tests: `python3 -m unittest discover -s test/uomure`
from `ds-bot`.
