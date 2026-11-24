import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../public/src/engine.js';
import {observe, ppoChoice, makePolicy} from '../public/src/agents.js';
import {compileActor, SWAP_TO_INDEX} from '../public/src/ppo-inference.js';
import ppoModel from '../public/src/ppo-model.js';
import {extractBotLevelStats, simulatePlayerPopulation} from '../public/src/difficulty.js';

test('JS MaskablePPO forward pass matches PyTorch exported logits and picks legal moves', () => {
  const actor = compileActor(ppoModel);
  for (const check of ppoModel.parity) {
    const game = new Game(check.level);
    const obs = observe(game, 'raw');
    const logits = actor.logits(game.board, game.moves, game.goal - game.collected);
    const legal = obs.candidates.map(c => SWAP_TO_INDEX[c.id]);

    let bestIdx = legal[0];
    let bestVal = -Infinity;
    for (const idx of legal) {
      if (logits[idx] > bestVal) {
        bestVal = logits[idx];
        bestIdx = idx;
      }
    }
    assert.equal(bestIdx, check.bestIdx);
    assert.ok(Math.abs(bestVal - check.topLogit) < 1e-4, `logit diff ${Math.abs(bestVal - check.topLogit)}`);

    const before = JSON.stringify(game);
    const chosen = ppoChoice(obs);
    assert.ok(obs.candidates.some(c => c.id === chosen));
    assert.equal(SWAP_TO_INDEX[chosen], check.bestIdx);
    assert.equal(chosen, makePolicy('ppo', 1001)(obs));
    assert.equal(JSON.stringify(game), before);
  }
});

test('difficulty predictor computes best-run efficiency and Roohi population survivorship', () => {
  const syntheticEpisodes = [
    ...Array.from({length: 18}, () => ({level: 1, agent: 'ppo', status: 'won', moves_used: 12, move_budget: 20, remaining: 0, goal: 24})),
    ...Array.from({length: 2}, () => ({level: 1, agent: 'ppo', status: 'lost', moves_used: 20, move_budget: 20, remaining: 3, goal: 24})),
    ...Array.from({length: 8}, () => ({level: 2, agent: 'ppo', status: 'won', moves_used: 18, move_budget: 22, remaining: 0, goal: 36})),
    ...Array.from({length: 12}, () => ({level: 2, agent: 'ppo', status: 'lost', moves_used: 22, move_budget: 22, remaining: 8, goal: 36})),
    ...Array.from({length: 20}, () => ({level: 3, agent: 'ppo', status: 'lost', moves_used: 23, move_budget: 23, remaining: 14, goal: 45})),
  ];

  const stats = extractBotLevelStats(syntheticEpisodes);
  assert.equal(stats.length, 3);
  assert.ok(stats[0].difficulty_logit < stats[1].difficulty_logit);
  assert.ok(stats[1].difficulty_logit < stats[2].difficulty_logit);
  assert.ok(stats[0].best_run_efficiency < stats[1].best_run_efficiency);

  const popA = simulatePlayerPopulation(stats, {numPlayers: 1000, seed: 77});
  const popB = simulatePlayerPopulation(stats, {numPlayers: 1000, seed: 77});
  assert.deepEqual(popA, popB);
  // Survivorship: weaker players churn on earlier levels so entering cohort skill rises.
  assert.ok(popA[1].active_cohort_mean_skill > popA[0].active_cohort_mean_skill);
  assert.ok(popA[2].active_cohort_mean_skill > popA[1].active_cohort_mean_skill);
  assert.ok(popA[0].pred_first_try_pass > popA[2].pred_first_try_pass);
});
