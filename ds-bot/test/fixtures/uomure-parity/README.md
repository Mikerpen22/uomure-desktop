# uomure parity fixtures

The three S4 enterprise scenarios and what bench_v2 recorded for them with F1, which
`scripts/uomure-parity.mjs` (`npm run uomure:parity`) and `test/uomure-parity.test.js`
compare the in-app sidecar against.

They come from the uomure research repository:

- `scenario`: `build_scenarios()` in `bench_v2/s4_enterprise_live.py`: each scenario's
  agents (role, topics, scopes, mandate), the six agents whose context the benchmark
  compiled (the first six non-human agents), and each round's scripted events.
- `recorded`: `bench_v2/runs/s4_enterprise/<scenario>_s1_F1_astra_evolved_haiku.json`:
  each round's adjudication, the committed and held requests, the digest headline, and
  each agent's compiled context and its token count.

Model replies and model token counts are left out: they are not deterministic, and parity
does not compare them. The scenario text is synthetic; it holds no personal data.

`export_fixtures.py` wrote these files and can write them again:

    python3 -B export_fixtures.py <research repo> <this folder>
