import {PROMPT_VERSION} from '../public/src/agents.js';

const ENDPOINT = 'https://api.typesafe.ai/v1/systemone';
const TIMEOUT_MS = 20000;
const INSTRUCTIONS = 'Select one legal swap to maximize the chance of collecting the remaining blue tiles before moves run out. Consider the current board, objective and remaining moves. Future refills are unknown; immediate effects, if supplied, cover only the first simultaneous clear. Choose exactly one supplied action ID.';

/** Official Choice schema: the state goes in `state`, every legal action ID becomes a choice. */
export function buildRequest(observation, model = 'jev-latest') {
  const {candidates, ...state} = observation;
  const criteria = Object.fromEntries(candidates.map(c => [
    c.id,
    JSON.stringify({swap: c.swap, ...(c.immediate ? {immediate: c.immediate} : {})}),
  ]));
  return {model, state, questions: {move: {type: 'choice', instructions: INSTRUCTIONS, criteria}}};
}

/** One billed request per decision. No retries and no silent fallback: every failure throws. */
export async function chooseJev(observation, {
  key = process.env.JEV_API_KEY,
  model = process.env.JEV_MODEL || 'jev-latest',
  fetchImpl = fetch,
} = {}) {
  if (!key) throw new Error('JEV_API_KEY is missing in .env');
  const {candidates} = observation;
  if (!candidates.length) throw new Error('No legal actions');
  if (candidates.length === 1) {
    return {action_id: candidates[0].id, provider: 'forced', latency_ms: 0, usage: {input_tokens: 0, output_tokens: 0}, prompt_version: PROMPT_VERSION};
  }

  const started = performance.now();
  let res;
  try {
    res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: {'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json'},
      body: JSON.stringify(buildRequest(observation, model)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'error',
    });
  } catch {
    throw new Error('Jev connection failed or timed out; no fallback move was played.');
  }
  if (!res.ok) throw new Error(`Jev HTTP ${res.status}; no fallback move was played.`);

  let data;
  try { data = await res.json(); } catch { throw new Error('Jev returned invalid JSON'); }
  const answer = data.answers?.move;
  if (!candidates.some(c => c.id === answer?.choice)) throw new Error('Jev returned an unknown action ID');

  return {
    action_id: answer.choice,
    provider: 'jev',
    requested_model: model,
    resolved_model: data.model ?? null,
    probabilities: answer.probabilities ?? null,
    confidence: answer.confidence ?? null,
    latency_ms: Math.round(performance.now() - started),
    usage: data.usage ?? {},
    prompt_version: PROMPT_VERSION,
  };
}
