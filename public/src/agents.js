import {Game, SIZE} from './engine.js';
import {compileActor, SWAP_TO_INDEX} from './ppo-inference.js';
import ppoModel from './ppo-model.js';

export const PROMPT_VERSION = 'match3-choice-v1';
export const TILE_NAMES = ['blue', 'coral', 'yellow', 'green', 'purple'];

const RULES = '7x7 match-3. Coordinates are 1-based [row,column], top to bottom and left to right. Swap two orthogonally adjacent tiles. Horizontal/vertical runs of at least 3 clear simultaneously; intersections count once. Surviving tiles fall within their columns and empty top cells get independent uniform draws from five colors. Cascades repeat until stable. Each legal swap costs one move. All blue clears count. Win when the blue goal is met after the full cascade, including the last move. No legal swaps means the game ends. Future draws are unknown.';

const toCoord = i => [Math.floor(i / SIZE) + 1, i % SIZE + 1];
const toIndex = ([r, c]) => (r - 1) * SIZE + (c - 1);

/**
 * Provider-neutral view of the game. Never includes the seed or future refills.
 * `raw` lists legal swaps only; `effects` adds each swap's first-clear counts.
 */
export function observe(game, mode = 'effects') {
  if (!['raw', 'effects'].includes(mode)) throw new Error('Unknown observation mode');
  return {
    rules: RULES,
    board: game.board.map(row => row.map(v => TILE_NAMES[v])),
    objective: {color: 'blue', remaining: Math.max(0, game.goal - game.collected)},
    moves_remaining: game.moves,
    candidates: game.actions().map(a => ({
      id: a.id,
      swap: [toCoord(a.a), toCoord(a.b)],
      ...(mode === 'effects' ? {immediate: {blue_cleared: a.target, total_cleared: a.total}} : {}),
    })),
    observation_mode: mode,
  };
}

/** Rebuild a simulation game from an observation, so policies only see what the observation shows. */
function gameFromObservation(observation, rng = 0) {
  return Game.fromState({
    board: observation.board.map(row => row.map(name => TILE_NAMES.indexOf(name))),
    moves: observation.moves_remaining,
    goal: observation.objective.remaining,
    rng,
  });
}

/** Most blue tiles in the first clear, then most tiles overall. Candidate order breaks ties. */
export function greedyChoice(observation) {
  const sim = gameFromObservation(observation);
  const effects = new Map(sim.actions().map(a => [a.id, a]));
  const scored = observation.candidates.map(c => {
    const e = c.immediate ?? {blue_cleared: effects.get(c.id).target, total_cleared: effects.get(c.id).total};
    return {id: c.id, blue: e.blue_cleared, total: e.total_cleared};
  });
  scored.sort((a, b) => b.blue - a.blue || b.total - a.total);
  return scored[0]?.id;
}

/** Seeded uniform policy (LCG). Kept identical to the original baseline. */
export function randomPolicy(seed) {
  let state = (seed ^ 0xa5a5a5a5) >>> 0;
  return observation => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return observation.candidates[Math.floor(state / 4294967296 * observation.candidates.length)].id;
  };
}

/**
 * Monte Carlo policy. For each candidate swap it plays `rollouts` simulated games to the end,
 * sampling refills from its own RNG (the real seed is never seen) and continuing with greedy moves.
 * All candidates share the same sampled refill streams (common random numbers) to reduce noise.
 * Picks the highest simulated win rate, then the highest mean progress toward the goal.
 */
export function monteCarloPolicy(seed, {rollouts = 8} = {}) {
  let state = (seed ^ 0x3c6ef372) >>> 0;
  const nextSeed = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);

  return observation => {
    const {candidates} = observation;
    if (candidates.length === 1) return candidates[0].id;
    const goal = observation.objective.remaining;
    const streams = Array.from({length: rollouts}, nextSeed);

    let best = null;
    for (const candidate of candidates) {
      const [a, b] = candidate.swap.map(toIndex);
      let wins = 0, progress = 0;
      for (const stream of streams) {
        const sim = gameFromObservation(observation, stream);
        sim.apply(a, b);
        while (sim.collected < goal && sim.moves > 0) {
          const next = sim.greedy();
          if (!next) break;
          sim.apply(next.a, next.b);
        }
        if (sim.collected >= goal) wins++;
        progress += Math.min(sim.collected, goal) / goal;
      }
      const score = {id: candidate.id, winRate: wins / rollouts, progress: progress / rollouts};
      if (!best || score.winRate > best.winRate || (score.winRate === best.winRate && score.progress > best.progress)) best = score;
    }
    return best.id;
  };
}

let cachedPpoActor = null;
const getPpoActor = () => (cachedPpoActor ??= compileActor(ppoModel));

/** MaskablePPO actor choice from raw board, remaining moves, and remaining blue goal. */
export function ppoChoice(observation) {
  const {candidates} = observation;
  if (candidates.length === 1) return candidates[0].id;
  const boardIndices = observation.board.map(row => row.map(name => TILE_NAMES.indexOf(name)));
  const logits = getPpoActor().logits(boardIndices, observation.moves_remaining, observation.objective.remaining);
  let bestId = candidates[0].id;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const score = logits[SWAP_TO_INDEX[c.id]];
    if (score > bestScore) {
      bestScore = score;
      bestId = c.id;
    }
  }
  return bestId;
}

export const AGENTS = {
  random: {label: 'Random', describe: 'Geçerli hamlelerden rastgele birini seçer.'},
  greedy: {label: 'Greedy', describe: 'Anında en çok maviyi patlatan hamleyi seçer.'},
  mc: {label: 'Monte Carlo', describe: 'Her hamleyi geleceği örnekleyerek simüle eder, kazanma oranı en yüksek olanı seçer.'},
  ppo: {label: 'PPO (DRL)', describe: 'Rastgele tahtalarda eğitilmiş MaskablePPO sinir ağı ile ham tahtadan hamle seçer.'},
};

/** Build a local (free, deterministic per seed) policy: observation -> action id. */
export function makePolicy(agent, seed, options = {}) {
  if (agent === 'random') return randomPolicy(seed);
  if (agent === 'greedy' || agent === 'mock') return greedyChoice;
  if (agent === 'mc') return monteCarloPolicy(seed, options);
  if (agent === 'ppo') return ppoChoice;
  throw new Error(`Unknown local agent: ${agent}`);
}
