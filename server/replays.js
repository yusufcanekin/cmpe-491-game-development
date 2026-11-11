// Saved episode traces (results/<run>/runs.jsonl) for the replay viewer. Read-only; no API calls.
// Only the raw JSONL lines and a small index are cached; a full episode is parsed when it is requested.
import {readFile, stat} from 'node:fs/promises';
import {join} from 'node:path';

const RUN_ID = /^[\w-][\w.-]*$/;
const CACHE_SIZE = 3;
const cache = new Map(); // file -> {mtimeMs, run}

const INDEX_FIELDS = ['level', 'agent', 'mode', 'seed', 'status', 'goal', 'collected', 'moves_used', 'move_budget'];

/**
 * A saved run as {index, lines}: one index row per episode that carries a full trace, plus the raw lines.
 * Throws for unknown or malformed run IDs.
 */
export async function loadRun(resultsDir, id) {
  if (typeof id !== 'string' || !RUN_ID.test(id) || id.includes('..')) throw new Error('Invalid run id');
  const file = join(resultsDir, id, 'runs.jsonl');
  const {mtimeMs} = await stat(file);
  const hit = cache.get(file);
  if (hit?.mtimeMs === mtimeMs) return hit.run;

  const lines = (await readFile(file, 'utf8')).split('\n').filter(Boolean);
  const index = [];
  lines.forEach((line, i) => {
    const e = JSON.parse(line);
    if (!Array.isArray(e.initial_board) || !Array.isArray(e.trace?.turns)) return;
    index.push({...Object.fromEntries(INDEX_FIELDS.map(k => [k, e[k]])), line: i});
  });
  const run = {index, lines};
  cache.delete(file);
  cache.set(file, {mtimeMs, run});
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  return run;
}

/** Lightweight listing for the UI: one row per traced episode, no boards. */
export function episodeIndex(run) {
  return run.index.map(({line, ...row}) => row);
}

/** The full saved episode (initial board, decisions, trace), or null. */
export function findEpisode(run, {level, agent, seed}) {
  const row = run.index.find(e => e.level === level && e.agent === agent && e.seed === seed);
  return row ? JSON.parse(run.lines[row.line]) : null;
}
