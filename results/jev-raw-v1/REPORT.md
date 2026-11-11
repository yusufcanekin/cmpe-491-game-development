# Jev / random / greedy benchmark

Model requested: `jev-1.14.0`. Observation: `raw`. Prompt: `match3-choice-v1`.

Fixed initial board per level; 20 shared refill seeds (1001–1020). No lookahead or future refill information. No silent fallback. Greedy computes immediate match counts itself from the raw board. These are exploratory agent-based completion rates, not human difficulty.

| Level | Agent | Wins / valid episodes | Completion rate | Wilson 95% interval | Moves on wins | Remaining blue on losses | API failures |
|---|---|---|---|---|---|---|---|
| 1 | random | 6/20 | 30% | 15%–52% | 16.8 | 5.6 | 0 |
| 1 | greedy | 19/20 | 95% | 76%–99% | 14.5 | 3.0 | 0 |
| 1 | jev | 12/20 | 60% | 39%–78% | 16.8 | 3.6 | 0 |
| 2 | random | 2/20 | 10% | 3%–30% | 21.0 | 10.1 | 0 |
| 2 | greedy | 8/20 | 40% | 22%–61% | 17.9 | 3.3 | 0 |
| 2 | jev | 5/20 | 25% | 11%–47% | 20.0 | 8.6 | 0 |
| 3 | random | 1/20 | 5% | 1%–24% | 23.0 | 15.9 | 0 |
| 3 | greedy | 1/20 | 5% | 1%–24% | 23.0 | 11.0 | 0 |
| 3 | jev | 0/20 | 0% | 0%–16% | — | 13.1 | 0 |

## Usage and runtime

- Completed live decisions: 1251; attempted: 1251.
- Resolved models: jev-1.14.0.
- Input tokens: 1,359,349; output tokens: 203,532.
- Total Jev episode wall time: 280.6 seconds.
- Decision latency: mean 221 ms, median 208 ms, p95 305 ms.
- Currency cost is not inferred from usage; consult provider billing.
- Raw traces include action probabilities, confidence, requested/resolved model IDs, latency, token usage, resulting boards and cascade events. Confidence is not a level win probability.

## Paired results against greedy

| Level | Both win | Jev only wins | Greedy only wins | Both lose |
|---|---|---|---|---|
| 1 | 12 | 0 | 7 | 1 |
| 2 | 2 | 3 | 6 | 9 |
| 3 | 0 | 0 | 1 | 19 |

Shared seeds do not synchronize boards after different actions. The three levels are development fixtures, not a held-out corpus. Twenty trials per level gives wide uncertainty intervals. These observations do not establish superiority across match-3 games or predict human completion rates. An immediate-effects Jev condition has not been run in this benchmark.
