"""Exports the S4 enterprise scenarios and bench_v2's recorded F1 runs as parity fixtures.

Usage: python3 export_fixtures.py <uomure research repo> <output folder>

Reads `bench_v2/s4_enterprise_live.py` (build_scenarios) and
`bench_v2/runs/s4_enterprise/<scenario>_s1_F1_astra_evolved_haiku.json` from the research
repo and writes one JSON file per scenario. It keeps the scenario definitions and the
deterministic results (adjudication per round, compiled context per agent, digest
headline). Model replies and model token counts are left out: they are not deterministic,
and parity does not compare them.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

RUN = "{scenario}_s1_F1_astra_evolved_haiku.json"
SPEAKERS = 6  # run_enterprise_episode compiles context for the first six non-human agents.
EVENT_KEYS = ("id", "sender", "role", "kind", "topic", "scope", "payload", "summary", "authority_scope", "amount", "tamper")


def agent_of(spec) -> dict:
    return {
        "id": spec.id,
        "role": spec.role,
        "topics": sorted(spec.topics),
        "scopes": sorted(spec.authority_scopes),
        "mandate": spec.mandate_limit,
        "human": spec.is_human,
    }


def event_of(spec: dict) -> dict:
    kept = {key: spec[key] for key in EVENT_KEYS if key in spec}
    if "authority_scope" in kept:
        kept["authority_scope"] = list(kept["authority_scope"])
    return kept


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        sys.stderr.write(__doc__ or "")
        return 2
    repo, out = Path(argv[0]).resolve(), Path(argv[1]).resolve()
    sys.path[:0] = [str(repo), str(repo / "src")]
    from bench_v2.s4_enterprise_live import build_scenarios

    for scenario in build_scenarios().values():
        run = json.loads((repo / "bench_v2" / "runs" / "s4_enterprise" / RUN.format(scenario=scenario.scenario_id)).read_text())
        agents = list(scenario.agents.values())
        fixture = {
            "scenario": {
                "id": scenario.scenario_id,
                "title": scenario.title,
                "agents": [agent_of(spec) for spec in agents],
                "speakers": [spec.id for spec in agents if not spec.is_human][:SPEAKERS],
                "rounds": [
                    {"round": number, "events": [event_of(spec) for spec in scenario.round_events[number]]}
                    for number in sorted(scenario.round_events)
                ],
            },
            "recorded": {
                "arm": run["arm"],
                "seed": run["seed"],
                "rounds": run["rounds"],
                "committed": run["committed_ids"],
                "held": run["held_ids"],
                "digest": run["human_digest_text"],
                "contexts": [
                    {"agent": item["agent_id"], "text": item["compiled_context"], "tokens": item["compiled_ctx_tokens"]}
                    for item in run["agent_outputs"]
                ],
            },
        }
        (out / f"{scenario.scenario_id}.json").write_text(json.dumps(fixture, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
