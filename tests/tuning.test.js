import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firstTrue, tune} from '../public/src/tuning.js';
import {runLocalEpisode} from '../public/src/simulate.js';

const row = completion_rate => ({completion_rate});

test('firstTrue finds the first true value of a monotone predicate', async () => {
  assert.equal(await firstTrue(1, 60, x => x >= 17), 17);
  assert.equal(await firstTrue(1, 60, () => true), 1);
  assert.equal(await firstTrue(1, 60, () => false), 61);
});

test('tune moves: rate rises with the budget; picks the closest value and evaluates each value once', async () => {
  const calls = [];
  const result = await tune({param: 'moves', target: 0.5, evaluate: v => { calls.push(v); return row(Math.min(1, v / 40)); }});
  assert.equal(result.value, 20);
  assert.ok(result.inRange);
  assert.equal(new Set(calls).size, calls.length);
  assert.deepEqual(result.points.map(p => p.value), [...calls].sort((a, b) => a - b));

  // 0.45 and 0.55 are equally close: prefer the value that meets the target.
  const tie = await tune({param: 'moves', target: 0.5, evaluate: v => row(v < 10 ? 0.45 : 0.55)});
  assert.equal(tie.value, 10);
});

test('tune goal: rate falls as the goal rises', async () => {
  const result = await tune({param: 'goal', target: 0.3, evaluate: v => row(Math.max(0, 1 - v / 50))});
  assert.equal(result.value, 35);
  assert.ok(result.inRange);
});

test('tune reports when the target is outside the search range', async () => {
  assert.equal((await tune({param: 'moves', target: 0.5, evaluate: () => row(0.1)})).inRange, false);
  assert.equal((await tune({param: 'moves', target: 0.5, evaluate: () => row(0.9)})).inRange, false);
  await assert.rejects(tune({param: 'moves', target: 1.5, evaluate: () => row(0)}), /Target/);
  await assert.rejects(tune({param: 'speed', target: 0.5, evaluate: () => row(0)}), /Unknown parameter/);
});

test('episodes honour move-budget and goal overrides', async () => {
  const short = await runLocalEpisode({level: 0, seed: 1001, agent: 'greedy', moves: 3});
  assert.equal(short.move_budget, 3);
  assert.ok(short.moves_used <= 3);
  assert.notEqual(short.status, 'won');

  const easy = await runLocalEpisode({level: 0, seed: 1001, agent: 'greedy', goal: 1});
  assert.equal(easy.goal, 1);
  assert.equal(easy.status, 'won');
  assert.equal(easy.remaining, 0);

  // Without overrides the level's own values are used.
  const plain = await runLocalEpisode({level: 1, seed: 1001, agent: 'greedy'});
  assert.deepEqual([plain.goal, plain.move_budget], [36, 22]);
});
