import {Game} from './engine.js';
import {observe, makePolicy} from './agents.js';

export const FIRST_SEED = 1001;
export const seedList = (trials, first = FIRST_SEED) => Array.from({length: trials}, (_, i) => first + i);

/**
 * Play one episode. The initial board is the level's fixed fixture; `seed` only drives refills.
 * `choose(observation)` may be sync or async and returns an action id or a decision object.
 * Optional `moves` / `goal` replace the level's move budget / blue goal (used by the difficulty tuner).
 */
export async function runEpisode({level, seed, agent, mode = 'effects', choose, keepTrace = false, moves: moveBudget, goal: blueGoal}) {
  const game = new Game(level);
  game.seed = seed;
  game.rng = seed;
  if (moveBudget != null) game.moves = moveBudget;
  if (blueGoal != null) game.goal = blueGoal;
  const goal = game.goal, moves = game.moves;
  const initialBoard = structuredClone(game.board);
  const decisions = [];
  const started = performance.now();
  let error = null;

  while (game.status === 'playing') {
    try {
      const raw = await choose(observe(game, mode));
      const decision = typeof raw === 'string' ? {action_id: raw} : raw;
      const action = game.actions().find(a => a.id === decision.action_id);
      if (!action) throw new Error('Invalid policy action');
      decisions.push({turn: game.turns.length + 1, ...decision});
      game.play(action.a, action.b);
    } catch (e) {
      error = e.message;
      break;
    }
  }

  const sum = key => decisions.reduce((s, d) => s + (d.usage?.[key] || 0), 0);
  return {
    level: level + 1, level_version: 1, agent, mode, seed,
    status: error ? 'infrastructure_failure' : game.status, error,
    goal, move_budget: moves,
    moves_used: moves - game.moves,
    collected: game.collected,
    remaining: Math.max(0, goal - game.collected),
    elapsed_ms: Math.round(performance.now() - started),
    input_tokens: sum('input_tokens'),
    output_tokens: sum('output_tokens'),
    ...(keepTrace ? {initial_board: initialBoard, decisions, trace: game.trace()} : {}),
  };
}

/** Convenience wrapper for the free local agents (random, greedy, mc). */
export function runLocalEpisode({level, seed, agent, mode, mcRollouts, keepTrace, moves, goal}) {
  const policy = makePolicy(agent, seed, {rollouts: mcRollouts});
  return runEpisode({level, seed, agent, mode, choose: policy, keepTrace, moves, goal});
}

export function wilson(wins, n, z = 1.96) {
  if (!n) return [null, null];
  const p = wins / n;
  const denom = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / denom;
  const margin = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom;
  return [center - margin, center + margin];
}

const mean = (rows, key) => rows.length ? rows.reduce((s, r) => s + r[key], 0) / rows.length : null;

/** One row per (level, agent): completion rate with Wilson 95% interval and episode statistics. */
export function summarize(results) {
  const groups = new Map();
  for (const r of results) {
    const key = `${r.level}|${r.agent}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].map(group => {
    const {level, agent, mode} = group[0];
    const valid = group.filter(r => r.status !== 'infrastructure_failure');
    const wins = valid.filter(r => r.status === 'won');
    const losses = valid.filter(r => r.status !== 'won');
    const [lo, hi] = wilson(wins.length, valid.length);
    return {
      level, agent, mode,
      attempts: group.length,
      completed_episodes: valid.length,
      infrastructure_failures: group.length - valid.length,
      wins: wins.length,
      completion_rate: valid.length ? wins.length / valid.length : null,
      ci95_low: lo,
      ci95_high: hi,
      mean_moves_on_wins: mean(wins, 'moves_used'),
      mean_remaining_on_losses: mean(losses, 'remaining'),
      dead_boards: valid.filter(r => r.status === 'dead').length,
      elapsed_ms: group.reduce((s, r) => s + r.elapsed_ms, 0),
      input_tokens: group.reduce((s, r) => s + r.input_tokens, 0),
      output_tokens: group.reduce((s, r) => s + r.output_tokens, 0),
    };
  });
}
