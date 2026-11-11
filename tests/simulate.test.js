import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../public/src/engine.js';
import {observe, monteCarloPolicy} from '../public/src/agents.js';
import {runLocalEpisode, summarize, wilson} from '../public/src/simulate.js';

test('Monte Carlo picks a legal action, is reproducible per seed and does not touch the game', () => {
  const game = new Game(1);
  const before = JSON.stringify(game);
  const observation = observe(game, 'raw');
  const a = monteCarloPolicy(7, {rollouts: 3})(observation);
  const b = monteCarloPolicy(7, {rollouts: 3})(observation);
  assert.ok(observation.candidates.some(c => c.id === a));
  assert.equal(a, b);
  assert.equal(JSON.stringify(game), before);
});

test('fromState + apply resolve cascades like play', () => {
  const game = new Game(0);
  const sim = Game.fromState({board: game.board, moves: game.moves, goal: game.goal, rng: game.rng});
  const action = game.greedy();
  game.play(action.a, action.b);
  sim.apply(action.a, action.b);
  assert.deepEqual(sim.board, game.board);
  assert.equal(sim.collected, game.collected);
  assert.equal(sim.moves, game.moves);
});

test('local episodes are deterministic and summaries use Wilson intervals', async () => {
  const one = await runLocalEpisode({level: 0, seed: 1001, agent: 'greedy'});
  const two = await runLocalEpisode({level: 0, seed: 1001, agent: 'greedy'});
  assert.deepEqual({...one, elapsed_ms: 0}, {...two, elapsed_ms: 0});

  const rows = [
    {level: 1, agent: 'x', mode: 'raw', status: 'won', moves_used: 10, remaining: 0, elapsed_ms: 1, input_tokens: 0, output_tokens: 0},
    {level: 1, agent: 'x', mode: 'raw', status: 'lost', moves_used: 20, remaining: 4, elapsed_ms: 1, input_tokens: 0, output_tokens: 0},
    {level: 1, agent: 'x', mode: 'raw', status: 'infrastructure_failure', moves_used: 0, remaining: 24, elapsed_ms: 1, input_tokens: 0, output_tokens: 0},
  ];
  const [s] = summarize(rows);
  assert.equal(s.completed_episodes, 2);
  assert.equal(s.completion_rate, 0.5);
  assert.equal(s.mean_remaining_on_losses, 4);
  assert.deepEqual([s.ci95_low, s.ci95_high], wilson(1, 2));
  assert.ok(Math.abs(wilson(19, 20)[0] - 0.7638641064874331) < 1e-12);
});
