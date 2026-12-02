# Mavi Hasat

A playable match-3 experiment for CMPE 491, with uniform random, objective-aware greedy, Monte Carlo, a trained MaskablePPO DRL agent, a local mock and live Jev. Requires Node.js 22+ to play and run all JS benchmarks/tests (no npm dependencies to install). Python 3.12+ is only needed if retraining the PPO model. Human play and offline benchmarks need no key.

## Play

Run `npm start` and open http://127.0.0.1:4911. The UI has three tabs:

- **Oyna**: click neighboring tiles to swap and collect blue tiles before moves run out. Pick an agent (Greedy, Monte Carlo, PPO (DRL), Jev) to play one move or autoplay until the game ends; every move is listed in the move log. Hints and trace download are included.
- **Simülasyon**: choose levels, agents (`random`, `greedy`, `mc`, `ppo`), trials and MC rollouts, then run a batch in background Web Workers. Results show completion rates with Wilson 95% intervals as a chart and a table, exportable as CSV. Saved benchmark folders under `results/` can be opened from the same viewer. Jev is not run from this tab because it is billed; use the CLI.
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
npm run evaluate -- --agents=random,greedy,mc,ppo --trials=20 --mode=raw --rollouts=8 --out=results/ppo-raw-v1
npm run evaluate -- --agents=mc --levels=2,3 --trials=10
npm run difficulty -- --runs=results/ppo-raw-v1,results/jev-raw-v1
```

Free agents (`random`, `greedy`, `mock`, `mc`, `ppo`) run in parallel worker threads; set the count with `--workers` (default CPU count − 1). Each episode depends only on its level, agent and seed, so results are identical to a sequential run; `runs.jsonl` keeps the canonical level → agent → seed order, while `progress.jsonl` and the console follow completion order. Jev episodes always run one at a time.

The evaluator uses the same fixed initial fixture per level and a shared list of refill seeds (1001 onward) for every policy. Random actions use a separate policy RNG. Greedy maximizes immediate blue clears, then total immediate clears; in raw mode it computes those effects itself from the board. Mock uses greedy through the decision interface and never calls a provider. Different policies consume refill draws differently, so shared seeds do not mean synchronized future boards.

Explicitly enable and bound paid work:

```
npm run jev:smoke
npm run evaluate -- --agents=greedy,jev --trials=1 --mode=raw --live --max-calls=25
```

The smoke script makes at most one live request. The evaluation call limit applies to the entire run, not each episode. Any Jev error or exhausted budget stops all further Jev work; incomplete episodes are infrastructure failures and excluded from completion rates. There are no paid calls in tests. Set `JEV_MODEL` to a resolved version to pin final experiments.

Each results directory contains `runs.jsonl` (boards, actions, cascades, decisions, model versions, usage, latency and errors), `summary.csv` (completion rates, Wilson 95% intervals, moves on wins, remaining goal on losses, dead boards and usage), and `config.json` (seeds, observation/prompt versions and call budget). Monetary cost is not estimated from token usage; use actual provider billing when reporting cost. These are **agent-based difficulty estimates**, not human difficulty. Twenty trials is exploratory, and the three level labels are provisional. No development/test split or human validation has been established.

## Human play sessions (Supabase)

The GitHub Pages build can log anonymous play sessions to a Supabase table, for human difficulty data. One row per game is sent when it ends (`won`/`lost`/`dead`), or as `abandoned` when the player restarts, switches level or closes the page after at least one move. A row holds the 1-based level, seed, outcome, blue collected, moves used, human vs. agent moves, hint count, duration, a random per-browser `player_id`, and the swaps as `[a, b, actor, collected_after]`. Boards are reproducible from level + seed + swaps. Local `npm start` play is never sent.

Setup: run `supabase/schema.sql` in the Supabase SQL editor (creates `play_sessions`, insert-only for the public key), then add the repository **variables** `SUPABASE_URL` and `SUPABASE_ANON_KEY` (anon or publishable key, never the service_role/secret key) under Settings → Secrets and variables → Actions, and re-run the Pages workflow. Read the data from the Supabase dashboard or export it as CSV.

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
- `public/src/agents.js`: provider-neutral observations and random, greedy, Monte Carlo and PPO policies.
- `public/src/ppo-inference.js`, `ppo-model.js`: zero-dependency pure-JS forward pass and exported MaskablePPO actor weights.
- `public/src/difficulty.js`, `scripts/predict-difficulty.js`: Kristensen & Burelli best-run efficiency and Roohi et al. population difficulty/churn predictor (`npm run difficulty`).
- `public/src/simulate.js`: shared episode runner and summary statistics (CLI and browser).
- `public/src/app.js`, `play.js`, `sim.js`, `chart.js`, `sim-worker.js`: UI (tabs, game view and animation, simulation view, chart/table, background worker).
- `server/jev.js`: request builder and validated Jev adapter.
- `public/src/replay.js`, `replay-model.js`: replay viewer and its DOM-free helpers.
- `server/replays.js`: reads saved traces for `/api/replays` (episode list) and `/api/replay` (one episode).
- `scripts/evaluate.js`: headless corpus evaluation.
- `scripts/serve.js`: local static server and same-origin Jev endpoint.
- `public/src/tuning.js`: parameter search used by the tuner.
- `scripts/tune.js`: difficulty tuner (parallel worker threads).
- `python/match3_env.py`, `verify_parity.py`, `train_ppo.py`: bit-exact Python mirror of `engine.js`, parity checker, and `MaskablePPO` trainer/exporter.

Remote Google Fonts are optional; system fallbacks work offline.

## Recorded raw-board benchmark

See `results/jev-raw-v1/REPORT.md` for the completed 180-episode comparison, including 60 live Jev games (1,251 API decisions). It pins `jev-1.14.0` and uses 20 shared seeds per level. Reproduce with:

```
npm run evaluate -- --agents=random,greedy,jev --trials=20 --mode=raw --model=jev-1.14.0 --live --max-calls=1300 --out=results/new-raw-run
python3 scripts/report-benchmark.py results/new-raw-run
```

Use a new output folder; this command makes paid calls. All 180 saved traces were replayed offline and all 120 random/greedy traces matched the earlier baseline.

## PPO comparator & difficulty/churn predictor

To provide an RL playtester baseline without adding runtime npm dependencies, `ppo` is trained offline in Python (`sb3-contrib` `MaskablePPO`) on a bit-exact port of the JS engine (`python/match3_env.py`), then exported to `public/src/ppo-model.js` and executed in pure JS (`public/src/ppo-inference.js`).

### Design details

- **Engine parity**: `python/match3_env.py` replicates `Mulberry32`, 7×7 initialization, simultaneous intersecting clears, column collapses, and row-major canonical swaps (`84` orthogonal pairs: 42 horizontal + 42 vertical). `python/verify_parity.py` asserts exact board, action, and status equality against `public/src/engine.js` across full greedy games.
- **Observation & masking**: `7×7×7` tensor with 5 one-hot tile channels, normalized `moves_remaining / 30`, and normalized `blue_remaining / 50`. Only raw board state is observed (no seed or future refills). Invalid swaps are masked at each step via `action_mask()`.
- **Network & export**: 3× `Conv2d(32, 3×3, pad=1)` + `ReLU` → `Linear(128)` + `ReLU` → `pi[128]` → `84` logits. Weights are exported as base64 `Float32Array` layers in `public/src/ppo-model.js`. `tests/ppo.test.js` verifies that JS forward-pass logits match PyTorch within `< 1e-4`.
- **Training distribution**: 200,000 steps (`train_ppo.py --steps=200000 --envs=8`), mixing 75% randomized initial boards (`goal ∈ [18, 51]`, `moves ∈ [14, 27]`) and 25% fixture initial boards with random refill seeds; benchmark seeds `1001–1020` are held out.
- **Difficulty & churn prediction (`npm run difficulty`)**: `public/src/difficulty.js` extracts `best_run_efficiency` (top 10% runs, Kristensen, Valdivia & Burelli 2020) and simulates 2,000 imaginary players across levels with `skill`, `persistence`, `boredom`, and per-attempt learning (Roohi et al., CHI PLAY '20). Note: population parameters (`skillOffset = -0.8`, `meanPersistence = 4.5`, etc.) are uncalibrated prior defaults until fit against human playtest data.

### Recorded PPO benchmark (`results/ppo-raw-v1`, 20 trials/level, raw mode)

| Level | `random` | `greedy` | `ppo` | `mc` (8 rollouts) |
|---|---|---|---|---|
| 1 (*İlk hasat*) | 30% (6/20) | 95% (19/20) | 70% (14/20) | 95% (19/20) |
| 2 (*Mavi mevsim*) | 10% (2/20) | 40% (8/20) | 45% (9/20) | 90% (18/20) |
| 3 (*Sonbahar*) | 5% (1/20) | 5% (1/20) | 5% (1/20) | 40% (8/20) |

### Retraining PPO

```bash
uv venv --python python3.12 .venv
uv pip install --python .venv/bin/python numpy torch gymnasium sb3-contrib
.venv/bin/python python/verify_parity.py
.venv/bin/python python/train_ppo.py --steps=500000 --envs=8
npm test
```

Use `--export-only` to re-export `public/src/ppo-model.js` from an existing `python/ppo_match3.zip` without retraining.

## 15-level corpus (`results/corpus-v1`, 50 trials/level, raw mode)

Levels 4–15 were appended to `LEVELS` (levels 1–3 and earlier results are unchanged). Each new level has its own fixture seed and blue goal; its move budget was set with `npm run tune -- --levels=<n> --agent=greedy --trials=200 --min=8 --max=40 --target=<t>`, with targets from 90% (level 4) down to 10% (level 15), so the corpus spans easy to hard for greedy. Because the levels were calibrated with greedy, greedy's spread across them is by construction and is not evidence that greedy predicts difficulty. PPO was not trained on levels 4–15, and level 9's 33-move budget is above PPO's 14–27 training range.

| Level | Goal / moves | `random` | `greedy` | `ppo` | `mc` (8 rollouts) |
|---|---|---|---|---|---|
| 1 *İlk hasat* | 24 / 20 | 32% | 82% | 76% | 94% |
| 2 *Mavi mevsim* | 36 / 22 | 12% | 42% | 48% | 86% |
| 3 *Sonbahar* | 45 / 23 | 4% | 6% | 12% | 54% |
| 4 *Çiy damlası* | 20 / 18 | 68% | 86% | 76% | 96% |
| 5 *Nehir kıyısı* | 26 / 26 | 44% | 92% | 68% | 92% |
| 6 *Göl başı* | 30 / 28 | 82% | 78% | 88% | 98% |
| 7 *Yağmur sonrası* | 34 / 27 | 48% | 70% | 66% | 94% |
| 8 *Mavi tarla* | 28 / 22 | 48% | 62% | 84% | 92% |
| 9 *Sis vadisi* | 38 / 33 | 38% | 44% | 54% | 96% |
| 10 *Gece yarısı* | 32 / 20 | 28% | 54% | 22% | 84% |
| 11 *Buzul* | 42 / 25 | 12% | 44% | 40% | 82% |
| 12 *Dolu fırtınası* | 40 / 30 | 22% | 30% | 30% | 80% |
| 13 *Derin su* | 46 / 28 | 8% | 14% | 12% | 66% |
| 14 *Okyanus* | 50 / 26 | 4% | 14% | 6% | 68% |
| 15 *Son hasat* | 48 / 28 | 0% | 18% | 4% | 42% |

Only `summary.csv` and `config.json` are committed: the full `runs.jsonl` is about 260 MB, above GitHub's file limit. Every episode is deterministic, so it can be regenerated exactly (about 5 minutes on 8 cores):

```
npm run evaluate -- --agents=random,greedy,mc,ppo --trials=50 --mode=raw --rollouts=8 --out=results/corpus-v1
```

## Next steps for continuing experiments

1. **Strengthen & tune PPO**: On Level 1, 200k raw-board steps reached 70% while `greedy` reached 95%. Train longer (`500k–1M+` steps), tune reward shaping / CNN capacity, add an `effects`-aware variant or DRL-guided MCTS (Roohi et al. 2021), or run `npm run difficulty` on larger trial counts.
2. **Expand the level corpus**: Three levels (`LEVELS[0..2]`) are not enough for statistically meaningful rank correlations (`Spearman ρ` / `Pearson r`), and 20 trials yield wide Wilson intervals. Define a broader corpus of 10–15+ levels spanning easy→hard regimes (using `npm run tune` to target specific pass rates) and evaluate local agents with `--trials=50` or `100`.
3. **Test `Jev` `raw` vs `effects`**: Recorded `results/jev-raw-v1` only evaluates `raw` observations. Running a bounded `--mode=effects` evaluation directly tests the *Code Owns the Simulation, Jev Owns the Evaluation* hypothesis (requires explicit user/budget approval for paid API calls).
4. **Human playtesting & calibration**: Add a server endpoint (e.g. `POST /api/human-run`) to record human traces and per-move `think_ms`, calibrate Roohi et al.'s population parameters (`skillOffset`, `persistence`, `boredom`) to real human cohorts, and optionally train a supervised human-like CNN (Gudmundsson et al. 2018) on the collected human moves.

## GitHub Pages demo

The public demo is hosted at https://yusufcanekin.github.io/cmpe-491-game-development/ . Pushes to `main` run `.github/workflows/pages.yml`: offline tests, `npm run build:pages`, and Pages deployment. Repository Pages must use **GitHub Actions** as its source.

The export contains only `public/` assets plus tracked benchmark summaries and per-episode replay JSON, under `dist/`. It never loads `.env` or packages server code. Browser play, local agents, Web Worker simulations, and saved results/replays work without a backend. Live Jev is disabled in the demo. Human game data is not centrally collected; trace downloads still work. Local `npm start` retains the live API behavior.
