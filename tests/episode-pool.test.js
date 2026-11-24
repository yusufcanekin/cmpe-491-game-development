import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runLocalEpisode} from '../public/src/simulate.js';
import {createPool} from '../scripts/episode-pool.js';

const strip = ({elapsed_ms, ...rest}) => rest;

test('worker pool returns the same episodes as a sequential run, in job order', async () => {
  const jobs = [];
  for (const agent of ['random', 'greedy', 'mc', 'ppo']) for (const seed of [1001, 1002]) {
    jobs.push({level: 1, seed, agent, mode: 'raw', mcRollouts: 2, keepTrace: true});
  }
  const seen = [];
  const pool = createPool(3);
  let parallel;
  try {
    parallel = await pool.run(jobs, (_, i) => seen.push(i));
  } finally {
    await pool.close();
  }
  const sequential = [];
  for (const job of jobs) sequential.push(await runLocalEpisode(job));

  assert.deepEqual(parallel.map(strip), sequential.map(strip));
  assert.deepEqual(seen.sort((a, b) => a - b), jobs.map((_, i) => i));
});
