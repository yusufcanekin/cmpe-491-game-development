// Difficulty tuning: find the move budget (or blue goal) at which an agent's completion rate is closest to a target.

/**
 * Tunable level parameters. `increasing`: does the completion rate rise with the value?
 * More moves make a level easier; a higher blue goal makes it harder.
 */
export const PARAMS = {
  moves: {increasing: true, min: 1, max: 60},
  goal: {increasing: false, min: 1, max: 150},
};

/** Smallest x in [lo, hi] with `pred(x)` true, assuming pred is false…false, true…true. Returns hi + 1 if none. */
export async function firstTrue(lo, hi, pred) {
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (await pred(mid)) hi = mid - 1;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * Binary-search the parameter for the completion-rate crossing, then pick whichever neighbour of the crossing
 * is closest to `target` (ties go to the side that meets the target).
 * `evaluate(value)` returns a summary row with `completion_rate`; each value is evaluated at most once.
 * Assumes the rate is monotone in the parameter; evaluate with the same seeds for every value so noise
 * does not break monotonicity more than necessary.
 */
export async function tune({param, target, evaluate, min, max, onPoint}) {
  const spec = PARAMS[param];
  if (!spec) throw new Error(`Unknown parameter: ${param}`);
  min ??= spec.min;
  max ??= spec.max;
  if (!(target > 0 && target < 1)) throw new Error('Target must be between 0 and 1');
  if (!(Number.isInteger(min) && Number.isInteger(max) && min >= 1 && min <= max)) throw new Error('Invalid search range');

  const cache = new Map();
  const point = async value => {
    if (!cache.has(value)) {
      const row = await evaluate(value);
      cache.set(value, row);
      onPoint?.(value, row);
    }
    return cache.get(value);
  };
  const rate = async value => (await point(value)).completion_rate ?? 0;
  const flipped = spec.increasing
    ? async v => await rate(v) >= target
    : async v => await rate(v) < target;

  const crossing = await firstTrue(min, max, flipped);
  const candidates = [crossing - 1, crossing].filter(v => v >= min && v <= max);
  for (const v of candidates) await point(v);

  const meets = v => cache.get(v).completion_rate >= target;
  const distance = v => Math.abs(cache.get(v).completion_rate - target);
  const EPS = 1e-9; // rates are win fractions; treat float noise as a tie
  const value = candidates.reduce((best, v) => {
    const d = distance(v) - distance(best);
    return d < -EPS || (Math.abs(d) <= EPS && meets(v) && !meets(best)) ? v : best;
  });

  return {
    value,
    // The crossing lies strictly inside the range; otherwise the target is unreachable within [min, max].
    inRange: crossing > min && crossing <= max,
    points: [...cache].sort((a, b) => a[0] - b[0]).map(([v, row]) => ({value: v, ...row})),
  };
}
