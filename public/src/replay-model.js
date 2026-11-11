// Pure helpers for the replay viewer (no DOM), shared with tests.
import {SIZE} from './engine.js';

export const STATUS_LABELS = {
  won: 'Kazandı',
  lost: 'Hamleler bitti',
  dead: 'Geçerli hamle kalmadı',
  infrastructure_failure: 'Altyapı hatası',
};

export const coord = i => `${Math.floor(i / SIZE) + 1},${i % SIZE + 1}`;
export const turnCount = episode => episode?.trace.turns.length ?? 0;

/** Board and counters after `k` turns (k = 0 is the initial board). `k` is clamped to the episode length. */
export function stateAt(episode, k) {
  const total = turnCount(episode);
  const n = Math.min(Math.max(0, k), total);
  const turn = n ? episode.trace.turns[n - 1] : null;
  return {
    n, total,
    finished: n === total,
    board: turn ? turn.board : episode.initial_board,
    moves: turn ? turn.moves : episode.move_budget,
    collected: turn ? turn.collected : 0,
    turn,
    gained: turn ? turn.frames.reduce((s, f) => s + f.target, 0) : 0,
    decision: turn ? episode.decisions?.find(d => d.turn === n) ?? null : null,
  };
}

const actionKey = turn => [turn.a, turn.b].sort((x, y) => x - y).join('-');

/**
 * First turn (1-based) at which two episodes of the same level and seed chose different swaps.
 * Until then their boards are identical, because refills come from the same seeded stream.
 * Returns null when both games are identical.
 */
export function firstDifference(a, b) {
  const ta = a.trace.turns, tb = b.trace.turns;
  const n = Math.min(ta.length, tb.length);
  for (let i = 0; i < n; i++) if (actionKey(ta[i]) !== actionKey(tb[i])) return i + 1;
  return ta.length === tb.length ? null : n + 1;
}

const pct = v => `%${Math.round(v * 100)}`;

/** One-line description of a provider decision (Jev metadata); empty for local agents. */
export function describeDecision(decision) {
  if (!decision) return '';
  if (decision.provider === 'forced') return 'Tek geçerli hamle vardı; API çağrısı yapılmadı.';
  if (decision.provider !== 'jev') return '';
  const parts = [];
  const p = decision.probabilities?.[decision.action_id];
  if (p != null) parts.push(`seçilen hamle olasılığı ${pct(p)}`);
  if (decision.confidence != null) parts.push(`güven ${pct(decision.confidence)}`);
  if (decision.latency_ms != null) parts.push(`${decision.latency_ms} ms`);
  return parts.length ? `Jev · ${parts.join(' · ')}` : '';
}

/** Highest-probability swaps of a Jev decision, as display-ready rows. */
export function topChoices(decision, limit = 3) {
  const probabilities = decision?.probabilities;
  if (!probabilities) return [];
  return Object.entries(probabilities)
    .sort((x, y) => y[1] - x[1])
    .slice(0, limit)
    .map(([id, p]) => {
      const [a, b] = id.split('-').map(Number);
      return {id, p, label: `(${coord(a)})↔(${coord(b)}) ${pct(p)}`, chosen: id === decision.action_id};
    });
}
