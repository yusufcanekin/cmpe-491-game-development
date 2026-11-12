# Mavi Hasat

A playable match-3 experiment for CMPE 491, with uniform random, objective-aware greedy, Monte Carlo, a local mock and live Jev. Requires Node.js 22+. No dependencies to install. Human play and offline benchmarks need no key.

## Play

Run `npm start` and open http://127.0.0.1:4911. The UI has three tabs:

- **Oyna**: click neighboring tiles to swap and collect blue tiles before moves run out. Pick an agent (Greedy, Monte Carlo, Jev) to play one move or autoplay until the game ends; every move is listed in the move log. Hints and trace download are included.
- **Simülasyon**: choose levels, agents, trials and MC rollouts, then run a batch in background Web Workers. Results show completion rates with Wilson 95% intervals as a chart and a table, exportable as CSV. Saved benchmark folders under `results/` can be opened from the same viewer. Jev is not run from this tab because it is billed; use the CLI.
- **Tekrar izle**: replay any saved benchmark episode from `results/*/runs.jsonl`, optionally two agents side by side on the same level and seed. Play/pause, step (← →, space), scrub and change speed. The seed list shows each agent's outcome, the side panel reports the first turn where the two games diverged, and Jev turns show the chosen move's probability, confidence and top alternatives. No API calls are made.

Reload after editing source.

## Monte Carlo agent

For each legal swap, `mc` plays `--rollouts` (default 8) simulated games to the end, continuing with greedy moves. Refills inside rollouts are sampled from the agent's own RNG (seeded from the episode seed), never from the real game seed, so it has no knowledge of future draws. All candidates share the same sampled refill streams (common random numbers). It picks the highest simulated win rate, then the highest mean progress. A full 3-level × 20-trial run takes about a minute.

The existing `.env` is loaded by the server. `JEV_API_KEY` enables Jev; optional `JEV_MODEL` selects a model (default `jev-latest`). The key stays on the server; only the `public/` directory is served. Jev uses the official `https://api.typesafe.ai/v1/systemone` Choice endpoint. Each non-forced Jev turn makes one billed request, with no automatic retries or silent greedy fallback. Autoplay ends on win/loss/dead board, provider error, or Stop (an already pending turn finishes). The local demo limits requests to 120 per server process. Restarting/reloading while a decision is pending discards the old response but does not refund the call.

Jev receives the current 7×7 board, remaining blue objective, remaining moves and legal swap IDs with 1-based coordinates. **Raw** supplies only that information; **effects** additionally supplies deterministic first-clear blue/total counts. Neither mode supplies the seed, future refills or sampled lookahead. Candidate order is fixed in row-major order. The model returns one legal ID. Its confidence is not an episode win probability.

## Reproducible comparisons

```
npm test
npm run evaluate -- --trials=20 --out=results/baseline-v1
npm run evaluate -- --agents=random,greedy,mock --trials=5 --mode=raw
npm run evaluate -- --agents=random,greedy,mc --trials=20 --mode=raw --rollouts=8 --out=results/mc-raw-v1
npm run evaluate -- --agents=mc --levels=2,3 --trials=10
```

The evaluator uses the same fixed initial fixture per level and a shared list of refill seeds (1001 onward) for every policy. Random actions use a separate policy RNG. Greedy maximizes immediate blue clears, then total immediate clears; in raw mode it computes those effects itself from the board. Mock uses greedy through the decision interface and never calls a provider. Different policies consume refill draws differently, so shared seeds do not mean synchronized future boards.

Explicitly enable and bound paid work:

```
npm run jev:smoke
npm run evaluate -- --agents=greedy,jev --trials=1 --mode=raw --live --max-calls=25
```

The smoke script makes at most one live request. The evaluation call limit applies to the entire run, not each episode. Any Jev error or exhausted budget stops all further Jev work; incomplete episodes are infrastructure failures and excluded from completion rates. There are no paid calls in tests. Set `JEV_MODEL` to a resolved version to pin final experiments.

Each results directory contains `runs.jsonl` (boards, actions, cascades, decisions, model versions, usage, latency and errors), `summary.csv` (completion rates, Wilson 95% intervals, moves on wins, remaining goal on losses, dead boards and usage), and `config.json` (seeds, observation/prompt versions and call budget). Monetary cost is not estimated from token usage; use actual provider billing when reporting cost. These are **agent-based difficulty estimates**, not human difficulty. Twenty trials is exploratory, and the three level labels are provisional. No development/test split or human validation has been established.

## Difficulty tuner

`npm run tune` finds, per level, the move budget (or blue goal) at which a local agent's completion rate is closest to a target. No API calls.

```
npm run tune -- --agent=greedy --trials=200
npm run tune -- --levels=2 --agent=mc --target=0.5 --trials=100 --out=tune-l2.json
npm run tune -- --param=goal --target=0.3 --agent=greedy
```

Options: `--levels` (default all), `--agent` (`random`, `greedy`, `mc`; default `mc`), `--param` (`moves` or `goal`; default `moves`), `--target` (default 0.5), `--trials` per evaluated value (default 100), `--rollouts`, `--min`/`--max` (search range), `--workers` (default CPU count − 1) and `--out` (JSON report).

It binary-searches the parameter, assuming the completion rate rises with moves and falls with the goal, and evaluates every value on the same refill seeds (1001 onward) so the comparison between values is paired. It then picks whichever neighbour of the crossing is closer to the target. Because that choice is made on the tuning seeds, the chosen value is re-measured on disjoint held-out seeds (50001 onward). Report the held-out rate, not the tuning rate. Episodes run in parallel worker threads. The initial board stays the level's fixture; only the budget or goal changes. The result is an agent-based estimate for that agent, not a human difficulty target.

## Rules and files

Only swaps that create a match consume a move. Matches clear simultaneously; intersecting cells count once. Surviving tiles fall within their columns and empty top cells receive independent uniform draws from five colors. Cascades repeat until stable; all blue clears count. Victory is checked after full resolution, including on the last move. Dead boards end without reshuffling. Three version-1 fixtures are deterministically constructed from fixed fixture seeds. Restarting reproduces the initial board and refills for the same action sequence. UI JSON downloads include the trace and Jev decision metadata; mixed human/agent play should not be treated as a pure-policy evaluation.

- `public/src/engine.js`: deterministic engine and fall trajectories.
- `public/src/agents.js`: provider-neutral observations and random, greedy and Monte Carlo policies.
- `public/src/simulate.js`: shared episode runner and summary statistics (CLI and browser).
- `public/src/app.js`, `play.js`, `sim.js`, `chart.js`, `sim-worker.js`: UI (tabs, game view and animation, simulation view, chart/table, background worker).
- `server/jev.js`: request builder and validated Jev adapter.
- `public/src/replay.js`, `replay-model.js`: replay viewer and its DOM-free helpers.
- `server/replays.js`: reads saved traces for `/api/replays` (episode list) and `/api/replay` (one episode).
- `scripts/evaluate.js`: headless corpus evaluation.
- `scripts/serve.js`: local static server and same-origin Jev endpoint.
- `public/src/tuning.js`: parameter search used by the tuner.
- `scripts/tune.js`: difficulty tuner (parallel worker threads).

Remote Google Fonts are optional; system fallbacks work offline.

## Recorded raw-board benchmark

See `results/jev-raw-v1/REPORT.md` for the completed 180-episode comparison, including 60 live Jev games (1,251 API decisions). It pins `jev-1.14.0` and uses 20 shared seeds per level. Reproduce with:

```
npm run evaluate -- --agents=random,greedy,jev --trials=20 --mode=raw --model=jev-1.14.0 --live --max-calls=1300 --out=results/new-raw-run
python3 scripts/report-benchmark.py results/new-raw-run
```

Use a new output folder; this command makes paid calls. All 180 saved traces were replayed offline and all 120 random/greedy traces matched the earlier baseline.
