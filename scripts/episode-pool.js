// Worker-thread pool for free local episodes (random, greedy, mock, mc, ppo). Shared by evaluate and tune.
// Each episode is deterministic for its (level, agent, seed), so results do not depend on which worker ran it.
import {Worker, isMainThread, parentPort} from 'node:worker_threads';
import {availableParallelism} from 'node:os';
import {runLocalEpisode} from '../public/src/simulate.js';

export const defaultWorkers = () => Math.max(1, availableParallelism() - 1);

/**
 * Fixed-size pool of episode workers. `run(jobs, onResult?)` resolves with results in job order;
 * `onResult(result, index)` is called as each episode finishes (completion order).
 * A job is the argument object of `runLocalEpisode`.
 */
export function createPool(size) {
  const workers = Array.from({length: size}, () => {
    const worker = new Worker(new URL(import.meta.url));
    worker.on('error', e => { console.error(e); process.exit(1); });
    return worker;
  });
  return {
    async run(jobs, onResult) {
      const results = new Array(jobs.length);
      let next = 0;
      await Promise.all(workers.map(worker => new Promise(done => {
        const feed = () => {
          if (next >= jobs.length) return done();
          const i = next++;
          worker.once('message', result => { results[i] = result; onResult?.(result, i); feed(); });
          worker.postMessage(jobs[i]);
        };
        feed();
      })));
      return results;
    },
    close: () => Promise.all(workers.map(w => w.terminate())),
  };
}

if (!isMainThread) {
  parentPort.on('message', async job => parentPort.postMessage(await runLocalEpisode(job)));
}
