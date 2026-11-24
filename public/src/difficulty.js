// Difficulty & churn prediction models based on:
// - Kristensen, Valdivia & Burelli (2020): best-run completion metrics from RL agents
// - Roohi, Relas, Takatalo, Heiskanen & Hämäläinen (CHI PLAY '20): Predicting Game Difficulty and Churn Without Players

const sigmoid = x => 1 / (1 + Math.exp(-x));
const logit = p => Math.log(p / (1 - p));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand) {
  const u1 = Math.max(1e-12, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Extract per-level bot metrics from episode rows (compatible with runs.jsonl).
 * Includes Kristensen & Burelli (2020) best-run efficiency (top `bestFraction` of runs).
 */
export function extractBotLevelStats(episodes, {bestFraction = 0.1} = {}) {
  const byLevel = new Map();
  for (const ep of episodes) {
    if (ep.status === 'infrastructure_failure') continue;
    if (!byLevel.has(ep.level)) byLevel.set(ep.level, []);
    byLevel.get(ep.level).push(ep);
  }

  return [...byLevel.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([level, group]) => {
      const n = group.length;
      const wins = group.filter(e => e.status === 'won');
      const winRate = wins.length / n;
      const meanRemainingRatio = group.reduce((s, e) => s + (e.remaining ?? 0) / Math.max(1, e.goal ?? 1), 0) / n;

      // Kristensen & Burelli (2020): score each episode by efficiency (lower = easier level).
      // Wins use moves_used / move_budget in (0, 1]; losses use 1 + remaining / goal.
      const efficiencies = group
        .map(e => (e.status === 'won'
          ? (e.moves_used ?? e.move_budget) / Math.max(1, e.move_budget ?? 1)
          : 1 + (e.remaining ?? 0) / Math.max(1, e.goal ?? 1)))
        .sort((a, b) => a - b);
      const topK = Math.max(1, Math.ceil(n * bestFraction));
      const bestRunEfficiency = efficiencies.slice(0, topK).reduce((s, x) => s + x, 0) / topK;

      // Smooth latent difficulty logit d_l: separates 0%-win levels via remaining ratio and best-run efficiency.
      const effectiveRate = wins.length > 0
        ? clamp(winRate, 0.02, 0.98)
        : clamp(0.02 * Math.exp(-3 * meanRemainingRatio), 0.002, 0.02);
      const difficultyLogit = -logit(effectiveRate);

      return {
        level,
        agent: group[0].agent,
        episodes: n,
        wins: wins.length,
        bot_completion_rate: winRate,
        mean_remaining_ratio: meanRemainingRatio,
        best_run_efficiency: bestRunEfficiency,
        difficulty_logit: difficultyLogit,
      };
    });
}

/**
 * Roohi et al. (2020) imaginary player population simulation across sequential levels.
 * Each synthetic player has skill, persistence (max failures before quitting), boredom, and per-attempt learning.
 *
 * `skillOffset` shifts AI-to-human baseline (negative when the bot is stronger than average humans, e.g. PPO/MC).
 */
export function simulatePlayerPopulation(levelStats, {
  numPlayers = 2000,
  seed = 2026,
  skillOffset = -0.8,
  skillScale = 1.0,
  learningRate = 0.18,
  meanPersistence = 4.5,
  baseBoredom = 0.03,
  easyBoredomBonus = 0.06,
} = {}) {
  const rand = mulberry32(seed);
  const players = Array.from({length: numPlayers}, () => {
    const zSkill = normal(rand);
    const zPers = normal(rand);
    const persistence = Math.max(1, Math.round(meanPersistence * Math.exp(0.55 * zPers)));
    const boredom = clamp(baseBoredom + 0.02 * Math.max(0, normal(rand)), 0.005, 0.25);
    return {skill: zSkill, persistence, boredom, active: true};
  });

  return levelStats.map(lvl => {
    const cohort = players.filter(p => p.active);
    const entering = cohort.length;
    if (!entering) {
      return {
        ...lvl,
        entering_players: 0,
        active_cohort_fraction: 0,
        active_cohort_mean_skill: null,
        pred_first_try_pass: null,
        pred_eventual_pass: null,
        pred_mean_attempts: null,
        pred_churn_rate: null,
      };
    }

    let firstTryWins = 0;
    let eventualWins = 0;
    let totalAttempts = 0;
    let churnedHere = 0;

    for (const p of cohort) {
      let attempts = 0;
      let won = false;
      while (attempts < p.persistence) {
        attempts++;
        totalAttempts++;
        const passProb = sigmoid(skillOffset + p.skill * skillScale + (attempts - 1) * learningRate - lvl.difficulty_logit);
        if (rand() < passProb) {
          won = true;
          if (attempts === 1) firstTryWins++;
          break;
        }
      }

      if (won) {
        eventualWins++;
        const pFirst = sigmoid(skillOffset + p.skill * skillScale - lvl.difficulty_logit);
        const boredomChurn = p.boredom + (pFirst > 0.9 ? easyBoredomBonus * (pFirst - 0.9) / 0.1 : 0);
        if (rand() < boredomChurn) {
          p.active = false;
          churnedHere++;
        }
      } else {
        p.active = false;
        churnedHere++;
      }
    }

    return {
      ...lvl,
      entering_players: entering,
      active_cohort_fraction: entering / numPlayers,
      active_cohort_mean_skill: cohort.reduce((s, p) => s + p.skill, 0) / entering,
      pred_first_try_pass: firstTryWins / entering,
      pred_eventual_pass: eventualWins / entering,
      pred_mean_attempts: totalAttempts / entering,
      pred_churn_rate: churnedHere / entering,
    };
  });
}
