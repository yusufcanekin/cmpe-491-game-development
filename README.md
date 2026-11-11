# Mavi Hasat

A playable match-3 experiment for CMPE 491, with uniform random, objective-aware greedy, a local mock and live Jev. Requires Node.js 22+. No dependencies to install. Human play and offline benchmarks need no key.

## Play

Run `npm start` and open http://127.0.0.1:4911. Click neighboring tiles to swap. Collect blue tiles before moves run out. The UI includes hints, a greedy step, a Jev step, and a stoppable Jev autoplay loop. Reload after editing source.

The existing `.env` is loaded by the server. `JEV_API_KEY` enables Jev; optional `JEV_MODEL` selects a model (default `jev-latest`). The key stays on the server; only the `public/` directory is served. Jev uses the official `https://api.typesafe.ai/v1/systemone` Choice endpoint. Each non-forced Jev turn makes one billed request, with no automatic retries or silent greedy fallback. Autoplay ends on win/loss/dead board, provider error, or Stop (an already pending turn finishes). The local demo limits requests to 120 per server process. Restarting/reloading while a decision is pending discards the old response but does not refund the call.

Jev receives the current 7×7 board, remaining blue objective, remaining moves and legal swap IDs with 1-based coordinates. **Raw** supplies only that information; **effects** additionally supplies deterministic first-clear blue/total counts. Neither mode supplies the seed, future refills or sampled lookahead. Candidate order is fixed in row-major order. The model returns one legal ID. Its confidence is not an episode win probability.

## Reproducible comparisons

```
npm test
npm run evaluate -- --trials=20 --out=results/baseline-v1
npm run evaluate -- --agents=random,greedy,mock --trials=5 --mode=raw
```

The evaluator uses the same fixed initial fixture per level and a shared list of refill seeds (1001 onward) for every policy. Random actions use a separate policy RNG. Greedy maximizes immediate blue clears, then total immediate clears; in raw mode it computes those effects itself from the board. Mock uses greedy through the decision interface and never calls a provider. Different policies consume refill draws differently, so shared seeds do not mean synchronized future boards.

Explicitly enable and bound paid work:

```
npm run jev:smoke
npm run evaluate -- --agents=greedy,jev --trials=1 --mode=raw --live --max-calls=25
```

The smoke script makes at most one live request. The evaluation call limit applies to the entire run, not each episode. Any Jev error or exhausted budget stops all further Jev work; incomplete episodes are infrastructure failures and excluded from completion rates. There are no paid calls in tests. Set `JEV_MODEL` to a resolved version to pin final experiments.

Each results directory contains `runs.jsonl` (boards, actions, cascades, decisions, model versions, usage, latency and errors), `summary.csv` (completion rates, Wilson 95% intervals, moves on wins, remaining goal on losses, dead boards and usage), and `config.json` (seeds, observation/prompt versions and call budget). Monetary cost is not estimated from token usage; use actual provider billing when reporting cost. These are **agent-based difficulty estimates**, not human difficulty. Twenty trials is exploratory, and the three level labels are provisional. No development/test split or human validation has been established.

## Rules and files

Only swaps that create a match consume a move. Matches clear simultaneously; intersecting cells count once. Surviving tiles fall within their columns and empty top cells receive independent uniform draws from five colors. Cascades repeat until stable; all blue clears count. Victory is checked after full resolution, including on the last move. Dead boards end without reshuffling. Three version-1 fixtures are deterministically constructed from fixed fixture seeds. Restarting reproduces the initial board and refills for the same action sequence. UI JSON downloads include the trace and Jev decision metadata; mixed human/agent play should not be treated as a pure-policy evaluation.

- `public/src/engine.js`: deterministic engine and fall trajectories.
- `public/src/agents.js`: provider-neutral observations and heuristic decisions.
- `public/src/app.js`: UI and animation.
- `server/jev.js`: request builder and validated Jev adapter.
- `scripts/evaluate.js`: headless corpus evaluation.
- `scripts/serve.js`: local static server and same-origin Jev endpoint.

Remote Google Fonts are optional; system fallbacks work offline.

## Recorded raw-board benchmark

See `results/jev-raw-v1/REPORT.md` for the completed 180-episode comparison, including 60 live Jev games (1,251 API decisions). It pins `jev-1.14.0` and uses 20 shared seeds per level. Reproduce with:

```
npm run evaluate -- --agents=random,greedy,jev --trials=20 --mode=raw --model=jev-1.14.0 --live --max-calls=1300 --out=results/new-raw-run
python3 scripts/report-benchmark.py results/new-raw-run
```

Use a new output folder; this command makes paid calls. All 180 saved traces were replayed offline and all 120 random/greedy traces matched the earlier baseline.
