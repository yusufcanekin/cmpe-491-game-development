// Anonymous play-session logging to Supabase. Active only when runtime-config.json carries a
// `telemetry` block, which the Pages build adds from SUPABASE_URL / SUPABASE_ANON_KEY.
// Local `npm start` play is never sent. Failures are silent: logging must not affect the game.
import {LEVELS} from './engine.js';

export const CLIENT_VERSION = 1;
const PLAYER_KEY = 'mavi-hasat-player';

/** Build the row for one game. Pure, so it is tested without a browser. */
export function buildSession({game, decisions, hints, startedAt, sessionId, playerId, now = Date.now(), abandoned = false}) {
  const actors = new Map(decisions.map(d => [d.turn, d.actor]));
  const turns = game.turns.map((t, i) => [t.a, t.b, actors.get(i) ?? 'human', t.collected]);
  const humanMoves = turns.filter(t => t[2] === 'human').length;
  return {
    player_id: playerId,
    session_id: sessionId,
    client_version: CLIENT_VERSION,
    level: game.level + 1,
    seed: game.seed,
    status: abandoned ? 'abandoned' : game.status,
    goal: game.goal,
    collected: game.collected,
    move_budget: LEVELS[game.level].moves,
    moves_used: game.turns.length,
    human_moves: humanMoves,
    agent_moves: turns.length - humanMoves,
    hints,
    duration_ms: Math.max(0, Math.min(86_400_000, Math.round(now - startedAt))),
    turns,
  };
}

function playerId() {
  try {
    let id = localStorage.getItem(PLAYER_KEY);
    if (!id) localStorage.setItem(PLAYER_KEY, id = crypto.randomUUID());
    return id;
  } catch {
    return crypto.randomUUID(); // storage blocked: one id per page load
  }
}

let endpoint = null;
export async function initTelemetry(configPromise) {
  try {
    const {telemetry} = await configPromise;
    if (telemetry?.url && telemetry?.key) endpoint = {url: `${telemetry.url.replace(/\/$/, '')}/rest/v1/play_sessions`, key: telemetry.key};
  } catch { /* no config: stay disabled */ }
}

export function sendSession(fields) {
  if (!endpoint) return;
  const row = buildSession({...fields, playerId: playerId()});
  fetch(endpoint.url, {
    method: 'POST',
    keepalive: true, // lets the abandoned-game row survive page close
    headers: {apikey: endpoint.key, 'Content-Type': 'application/json', Prefer: 'return=minimal'},
    body: JSON.stringify(row),
  }).catch(() => {});
}
