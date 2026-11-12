import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {loadRun, episodeIndex, findEpisode} from '../server/replays.js';
import {stateAt, firstDifference, describeDecision, topChoices} from '../public/src/replay-model.js';

const RESULTS = resolve('results');

test('loadRun keeps traced episodes only and rejects unsafe run ids', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'replays-'));
  try {
    await mkdir(join(dir, 'run-a'));
    const traced = {level: 1, agent: 'greedy', seed: 1001, status: 'won', initial_board: [[0]], trace: {turns: []}};
    const untraced = {level: 1, agent: 'random', seed: 1001, status: 'lost'};
    await writeFile(join(dir, 'run-a', 'runs.jsonl'), `${JSON.stringify(traced)}\n${JSON.stringify(untraced)}\n`);
    const run = await loadRun(dir, 'run-a');
    assert.deepEqual(episodeIndex(run), [{level: 1, agent: 'greedy', mode: undefined, seed: 1001, status: 'won', goal: undefined, collected: undefined, moves_used: undefined, move_budget: undefined}]);
    assert.deepEqual(findEpisode(run, {level: 1, agent: 'greedy', seed: 1001}), traced);
    assert.equal(findEpisode(run, {level: 1, agent: 'random', seed: 1001}), null);
    assert.equal(findEpisode(run, {level: 1, agent: 'greedy', seed: 9999}), null);
    for (const id of ['..', '../run-a', 'run-a/../run-a', '.hidden', '', null]) {
      await assert.rejects(loadRun(dir, id), /Invalid run id/);
    }
    await assert.rejects(loadRun(dir, 'missing'));
  } finally {
    await rm(dir, {recursive: true});
  }
});

test('stateAt walks a saved episode from the initial board to the final result', async () => {
  const run = await loadRun(RESULTS, 'jev-raw-v1');
  const episode = findEpisode(run, run.index[0]);
  const total = episode.trace.turns.length;
  assert.deepEqual(stateAt(episode, 0), {
    n: 0, total, finished: total === 0, board: episode.initial_board, moves: episode.move_budget,
    collected: 0, turn: null, gained: 0, decision: null,
  });
  const end = stateAt(episode, total + 5);
  assert.equal(end.n, total);
  assert.ok(end.finished);
  assert.equal(end.collected, episode.collected);
  assert.equal(end.moves, episode.move_budget - episode.moves_used);
  assert.equal(end.decision.turn, total);
});

test('boards of two agents on the same seed match until their first different swap', async () => {
  const run = await loadRun(RESULTS, 'jev-raw-v1');
  const episodes = run.index.map(row => findEpisode(run, row));
  let pairs = 0;
  for (const a of episodes) for (const b of episodes) {
    if (a.agent >= b.agent || a.level !== b.level || a.seed !== b.seed) continue;
    pairs++;
    assert.equal(firstDifference(a, a), null);
    const d = firstDifference(a, b);
    assert.notEqual(d, null);
    for (let k = 0; k < d; k++) assert.deepEqual(stateAt(a, k).board, stateAt(b, k).board);
  }
  assert.equal(pairs, 180);
});

test('Jev decisions are described with probabilities; local agents are not', () => {
  const decision = {provider: 'jev', action_id: '1-2', probabilities: {'1-2': 0.3, '3-4': 0.5, '5-6': 0.1, '8-9': 0.1}, confidence: 0.26, latency_ms: 483};
  assert.equal(describeDecision(decision), 'Jev · seçilen hamle olasılığı %30 · güven %26 · 483 ms');
  assert.deepEqual(topChoices(decision).map(c => [c.id, c.chosen]), [['3-4', false], ['1-2', true], ['5-6', false]]);
  assert.equal(topChoices(decision)[1].label, '(1,2)↔(1,3) %30');
  assert.equal(describeDecision({turn: 1, action_id: '1-2'}), '');
  assert.match(describeDecision({provider: 'forced', action_id: '1-2'}), /Tek geçerli hamle/);
  assert.deepEqual(topChoices({action_id: '1-2'}), []);
});
