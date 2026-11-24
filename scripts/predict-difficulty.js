// Predict human pass rates, attempts, and churn from saved agent runs (Roohi et al. 2020 + Kristensen & Burelli 2020).
//
//   npm run difficulty -- --runs=results/ppo-raw-v1,results/jev-raw-v1
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {extractBotLevelStats, simulatePlayerPopulation} from '../public/src/difficulty.js';

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : true];
}));

const runDirs = String(args.runs || 'results/mc-raw-v1,results/jev-raw-v1').split(',');
const skillOffset = args['skill-offset'] != null ? Number(args['skill-offset']) : -0.8;
const players = Number(args.players || 2000);

const episodes = [];
for (const dir of runDirs) {
  const text = await readFile(resolve(dir, 'runs.jsonl'), 'utf8');
  for (const line of text.split('\n').filter(Boolean)) episodes.push(JSON.parse(line));
}

const byAgent = new Map();
for (const ep of episodes) {
  if (!byAgent.has(ep.agent)) byAgent.set(ep.agent, []);
  byAgent.get(ep.agent).push(ep);
}

const pct = v => v == null ? '—' : `${(v * 100).toFixed(1)}%`;
const num = (v, d = 2) => v == null ? '—' : v.toFixed(d);

const rows = [];
for (const [agent, eps] of byAgent) {
  const stats = extractBotLevelStats(eps);
  // Weak policies (random) need less negative offset than strong policies (ppo/mc); default is shared unless tuned.
  const simulated = simulatePlayerPopulation(stats, {numPlayers: players, skillOffset});
  for (const r of simulated) {
    rows.push({
      agent,
      level: r.level,
      bot_win: pct(r.bot_completion_rate),
      best_10pct_eff: num(r.best_run_efficiency, 3),
      diff_logit: num(r.difficulty_logit, 2),
      pred_1st_pass: pct(r.pred_first_try_pass),
      pred_clear: pct(r.pred_eventual_pass),
      pred_attempts: num(r.pred_mean_attempts, 2),
      pred_churn: pct(r.pred_churn_rate),
      cohort_skill: num(r.active_cohort_mean_skill, 2),
    });
  }
}

rows.sort((a, b) => a.level - b.level || a.agent.localeCompare(b.agent));
console.table(rows);
