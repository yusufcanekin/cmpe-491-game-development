// Headless corpus evaluation. Free agents: random, greedy, mock, mc, ppo. Paid agent: jev (requires --live --max-calls).
// Free agents run in parallel worker threads (--workers); Jev episodes run one at a time on the main thread.
import {mkdir, writeFile, appendFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {LEVELS} from '../public/src/engine.js';
import {PROMPT_VERSION} from '../public/src/agents.js';
import {runEpisode, seedList, summarize} from '../public/src/simulate.js';
import {chooseJev} from '../server/jev.js';
import {createPool, defaultWorkers} from './episode-pool.js';

try { process.loadEnvFile('.env'); } catch (e) { if (e.code !== 'ENOENT') throw e; }

const args = Object.fromEntries(process.argv.slice(2).map(arg => {
  const [key, ...value] = arg.replace(/^--/, '').split('=');
  return [key, value.length ? value.join('=') : true];
}));
if (args.model) process.env.JEV_MODEL = String(args.model);

const agents = String(args.agents || 'random,greedy').split(',');
const trials = Number(args.trials || 20);
const mode = String(args.mode || 'effects');
const maxCalls = Number(args['max-calls'] || 0);
const mcRollouts = Number(args.rollouts || 8);
const levels = args.levels ? String(args.levels).split(',').map(n => Number(n) - 1) : LEVELS.map((_, i) => i);
const workers = Number(args.workers || defaultWorkers());

const KNOWN = ['random', 'greedy', 'mock', 'mc', 'ppo', 'jev'];
if (!agents.every(a => KNOWN.includes(a))) throw new Error(`Unknown agent. Use: ${KNOWN.join(',')}`);
if (!Number.isInteger(trials) || trials < 1 || trials > 10000) throw new Error('Invalid --trials');
if (!['raw', 'effects'].includes(mode)) throw new Error('Invalid --mode');
if (!Number.isInteger(mcRollouts) || mcRollouts < 1) throw new Error('Invalid --rollouts');
if (!levels.every(l => LEVELS[l])) throw new Error('Invalid --levels');
if (!Number.isInteger(workers) || workers < 1) throw new Error('Invalid --workers');
if (agents.includes('jev') && (!args.live || !Number.isInteger(maxCalls) || maxCalls < 1)) {
  throw new Error('Jev requires --live --max-calls=<explicit limit>');
}

const seeds = seedList(trials);
const output = resolve(String(args.out || `results/${Date.now()}`));
await mkdir(output, {recursive: true});
await writeFile(resolve(output, 'progress.jsonl'), '');

// Paid-call budget shared by the whole run. Any Jev error stops all further Jev work.
let liveCalls = 0, liveStopped = false;
async function jevChoose(observation) {
  if (observation.candidates.length > 1) {
    if (liveCalls >= maxCalls) throw new Error('Live call budget exhausted');
    liveCalls++;
  }
  return chooseJev(observation);
}

// Every (level, agent, seed) episode, in the canonical order used for runs.jsonl.
const jobs = [];
for (const level of levels) for (const agent of agents) for (const seed of seeds) jobs.push({level, agent, seed});
const slots = new Array(jobs.length);

// progress.jsonl and the console follow completion order; writes are chained so lines never interleave.
let progressWrites = Promise.resolve();
function record(index, result) {
  slots[index] = result;
  progressWrites = progressWrites.then(() => appendFile(resolve(output, 'progress.jsonl'), JSON.stringify(result) + '\n'));
  console.log(`${result.agent} level=${result.level} seed=${result.seed} status=${result.status} blue=${result.collected}/${result.goal} moves=${result.moves_used} calls=${liveCalls}`);
}

async function runLocal() {
  const local = jobs.map((job, i) => ({job, i})).filter(({job}) => job.agent !== 'jev');
  if (!local.length) return;
  const pool = createPool(Math.min(workers, local.length));
  try {
    await pool.run(
      local.map(({job}) => ({...job, mode, mcRollouts, keepTrace: true})),
      (result, k) => record(local[k].i, result),
    );
  } finally {
    await pool.close();
  }
}

async function runJev() {
  for (const [i, {level, agent, seed}] of jobs.entries()) {
    if (agent !== 'jev' || liveStopped) continue;
    const result = await runEpisode({level, seed, agent, mode, choose: jevChoose, keepTrace: true});
    record(i, result);
    if (result.error) liveStopped = true;
  }
}

await Promise.all([runLocal(), runJev()]);
await progressWrites;
const results = slots.filter(Boolean);

const summaries = summarize(results);
const columns = Object.keys(summaries[0]);
await writeFile(resolve(output, 'runs.jsonl'), results.map(r => JSON.stringify(r)).join('\n') + '\n');
await writeFile(resolve(output, 'summary.csv'), [columns.join(','), ...summaries.map(r => columns.map(k => r[k] ?? '').join(','))].join('\n') + '\n');
await writeFile(resolve(output, 'config.json'), JSON.stringify({
  rules_version: 1,
  prompt_version: PROMPT_VERSION,
  agents, trials, mode, seeds,
  levels: levels.map(l => l + 1),
  mc_rollouts: agents.includes('mc') ? mcRollouts : undefined,
  live_call_limit: maxCalls,
  live_calls_attempted: liveCalls,
  requested_model: process.env.JEV_MODEL || 'jev-latest',
  interpretation: 'Agent-based completion rates, not human difficulty. Shared refill seeds do not keep boards synchronized after different moves. No silent fallback.',
}, null, 2));

console.table(summaries.map(s => ({level: s.level, agent: s.agent, episodes: s.completed_episodes, wins: s.wins, win_rate: s.completion_rate, failures: s.infrastructure_failures})));
console.log(`Saved: ${output}`);
