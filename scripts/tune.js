// Difficulty tuner: for each level, find the move budget (or blue goal) at which a local agent's completion rate
// is closest to a target, then re-check that value on held-out seeds. Free agents only; no API calls.
//
//   npm run tune -- --levels=2 --agent=mc --target=0.5 --param=moves --trials=100
import {Worker, isMainThread, parentPort} from 'node:worker_threads';
import {availableParallelism} from 'node:os';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {LEVELS} from '../public/src/engine.js';
import {runLocalEpisode, seedList, summarize, FIRST_SEED} from '../public/src/simulate.js';
import {PARAMS, tune} from '../public/src/tuning.js';

const HELD_OUT_FIRST_SEED = 50001;
const pct = v => v == null ? '—' : `${(v * 100).toFixed(0)}%`;
const ci = row => `${pct(Math.max(0, row.ci95_low))}–${pct(Math.min(1, row.ci95_high))}`;

/** Fixed-size pool of episode workers. `run(jobs)` resolves with results in job order. */
function createPool(size) {
  const workers = Array.from({length: size}, () => {
    const worker = new Worker(new URL(import.meta.url));
    worker.on('error', e => { console.error(e); process.exit(1); });
    return worker;
  });
  return {
    async run(jobs) {
      const results = new Array(jobs.length);
      let next = 0;
      await Promise.all(workers.map(worker => new Promise(done => {
        const feed = () => {
          if (next >= jobs.length) return done();
          const i = next++;
          worker.once('message', result => { results[i] = result; feed(); });
          worker.postMessage(jobs[i]);
        };
        feed();
      })));
      return results;
    },
    close: () => Promise.all(workers.map(w => w.terminate())),
  };
}

function parseArgs() {
  const args = Object.fromEntries(process.argv.slice(2).map(arg => {
    const [key, ...value] = arg.replace(/^--/, '').split('=');
    return [key, value.length ? value.join('=') : true];
  }));
  const config = {
    levels: args.levels ? String(args.levels).split(',').map(n => Number(n) - 1) : LEVELS.map((_, i) => i),
    agent: String(args.agent || 'mc'),
    param: String(args.param || 'moves'),
    target: Number(args.target ?? 0.5),
    trials: Number(args.trials || 100),
    rollouts: Number(args.rollouts || 8),
    workers: Number(args.workers || Math.max(1, availableParallelism() - 1)),
    out: args.out ? resolve(String(args.out)) : null,
  };
  config.min = Number(args.min ?? PARAMS[config.param]?.min);
  config.max = Number(args.max ?? PARAMS[config.param]?.max);

  if (!config.levels.every(l => LEVELS[l])) throw new Error('Invalid --levels');
  if (!['random', 'greedy', 'mc', 'ppo'].includes(config.agent)) throw new Error('--agent must be random, greedy, mc or ppo');
  if (!PARAMS[config.param]) throw new Error('--param must be moves or goal');
  if (!(config.target > 0 && config.target < 1)) throw new Error('--target must be between 0 and 1 (e.g. 0.5)');
  if (!Number.isInteger(config.trials) || config.trials < 1 || config.trials > 10000) throw new Error('Invalid --trials');
  if (!Number.isInteger(config.rollouts) || config.rollouts < 1) throw new Error('Invalid --rollouts');
  if (!Number.isInteger(config.workers) || config.workers < 1) throw new Error('Invalid --workers');
  if (!Number.isInteger(config.min) || !Number.isInteger(config.max) || config.min < 1 || config.min > config.max) throw new Error('Invalid --min/--max');
  return config;
}

async function main() {
  const config = parseArgs();
  const pool = createPool(config.workers);
  const tuneSeeds = seedList(config.trials, FIRST_SEED);
  const heldOutSeeds = seedList(config.trials, HELD_OUT_FIRST_SEED);

  /** Completion summary of `agent` on `level` with the parameter set to `value`, over the given seeds. */
  const evaluate = async (level, value, seeds) => {
    const jobs = seeds.map(seed => ({level, seed, agent: config.agent, mode: 'raw', mcRollouts: config.rollouts, [config.param]: value}));
    return summarize(await pool.run(jobs))[0];
  };

  console.log(`Tuning ${config.param} for ${config.agent}${config.agent === 'mc' ? ` (${config.rollouts} rollouts)` : ''} · target ${pct(config.target)} · ${config.trials} trials per value · ${config.workers} workers`);
  const report = [];
  try {
    for (const level of config.levels) {
      const {name, [config.param]: current} = LEVELS[level];
      console.log(`\nLevel ${level + 1} · ${name} · current ${config.param} = ${current}`);
      const started = performance.now();
      const result = await tune({
        param: config.param, target: config.target, min: config.min, max: config.max,
        evaluate: value => evaluate(level, value, tuneSeeds),
        onPoint: (value, row) => console.log(`  ${config.param}=${String(value).padStart(3)}  ${pct(row.completion_rate).padStart(4)}  (95% CI ${ci(row)})`),
      });
      const tuned = result.points.find(p => p.value === result.value);
      const currentRow = result.points.find(p => p.value === current) ?? await evaluate(level, current, tuneSeeds);
      const heldOut = await evaluate(level, result.value, heldOutSeeds);
      const seconds = (performance.now() - started) / 1000;

      console.log(`  → recommended ${config.param} = ${result.value}: ${pct(tuned.completion_rate)} on tuning seeds, ${pct(heldOut.completion_rate)} (95% CI ${ci(heldOut)}) on held-out seeds`);
      console.log(`    current ${config.param} = ${current}: ${pct(currentRow.completion_rate)} · ${seconds.toFixed(1)} s`);
      if (!result.inRange) console.log(`    ! target not reached inside ${config.param} ∈ [${config.min}, ${config.max}]; widen with --min/--max`);

      const pick = row => ({completion_rate: row.completion_rate, ci95_low: row.ci95_low, ci95_high: row.ci95_high, wins: row.wins, episodes: row.completed_episodes});
      report.push({
        level: level + 1, name, param: config.param,
        current: {value: current, ...pick(currentRow)},
        recommended: {value: result.value, tuning: pick(tuned), held_out: pick(heldOut)},
        in_range: result.inRange,
        points: result.points.map(p => ({value: p.value, ...pick(p)})),
      });
    }
  } finally {
    await pool.close();
  }

  if (config.out) {
    await writeFile(config.out, JSON.stringify({
      rules_version: 1,
      agent: config.agent, param: config.param, target: config.target, trials: config.trials,
      mc_rollouts: config.agent === 'mc' ? config.rollouts : undefined,
      search_range: [config.min, config.max],
      tuning_seeds: [tuneSeeds[0], tuneSeeds.at(-1)],
      held_out_seeds: [heldOutSeeds[0], heldOutSeeds.at(-1)],
      interpretation: 'Agent-based completion rates, not human difficulty. The value is chosen on tuning seeds and re-measured on disjoint held-out seeds.',
      levels: report,
    }, null, 2) + '\n');
    console.log(`\nSaved: ${config.out}`);
  }
}

if (isMainThread) {
  await main().catch(e => {
    console.error(`Error: ${e.message}`);
    process.exit(1);
  });
} else {
  parentPort.on('message', async job => parentPort.postMessage(await runLocalEpisode(job)));
}
