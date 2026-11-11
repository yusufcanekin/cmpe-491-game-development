// Saved episode traces (results/<run>/runs.jsonl) for the replay viewer. Read-only; no API calls.
import {readFile, stat} from 'node:fs/promises';
import {join} from 'node:path';

const RUN_ID = /^[\w-][\w.-]*$/;
const CACHE_SIZE = 3;
const cache = new Map(); // file -> {mtimeMs, episodes}

/** All episodes of a saved run that carry a full trace. Throws for unknown or malformed run IDs. */
export async function loadRun(resultsDir, id) {
  if (typeof id !== 'string' || !RUN_ID.test(id) || id.includes('..')) throw new Error('Invalid run id');
  const file = join(resultsDir, id, 'runs.jsonl');
  const {mtimeMs} = await stat(file);
  const hit = cache.get(file);
  if (hit?.mtimeMs === mtimeMs) return hit.episodes;

  const episodes = (await readFile(file, 'utf8'))
    .split('\n').filter(Boolean).map(line => JSON.parse(line))
    .filter(e => Array.isArray(e.initial_board) && Array.isArray(e.trace?.turns));
  cache.delete(file);
  cache.set(file, {mtimeMs, episodes});
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  return episodes;
}

/** Lightweight listing: one row per episode, no boards. */
export function episodeIndex(episodes) {
  return episodes.map(({level, agent, mode, seed, status, goal, collected, moves_used, move_budget}) =>
    ({level, agent, mode, seed, status, goal, collected, moves_used, move_budget}));
}

export function findEpisode(episodes, {level, agent, seed}) {
  return episodes.find(e => e.level === level && e.agent === agent && e.seed === seed) ?? null;
}
