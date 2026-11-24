// Replay viewer: step through saved benchmark episodes, two agents side by side on the same level and seed.
import {LEVELS, SIZE} from './engine.js';
import {TILE_NAMES} from './agents.js';
import {AGENT_LABELS} from './chart.js';
import {STATUS_LABELS, coord, turnCount, stateAt, firstDifference, describeDecision, topChoices} from './replay-model.js';

const $ = s => document.querySelector(s);
const wait = ms => new Promise(r => setTimeout(r, ms));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const AGENT_ORDER = ['random', 'greedy', 'mock', 'mc', 'ppo', 'jev'];
const agentLabel = agent => AGENT_LABELS[agent] ?? agent;
const agentColor = agent => `var(--s-${agent === 'mock' ? 'greedy' : agent})`;

const state = {
  runs: [],
  runId: null,
  index: [],            // episode listing of the selected run
  level: null,          // 1-based, as stored in runs.jsonl
  seed: null,
  agents: [null, null], // [A, B]; B may be null
  views: [],            // one per shown episode
  turn: 0,
  speed: 1,
  playing: false,
  animating: false,
  token: 0,             // bumps on every jump/reload; stale animations check it and bail out
  episodeCache: new Map(),
};

/** Animation duration scaled by the playback speed. */
const ms = base => reducedMotion() ? 0 : base / state.speed;
const maxTurn = () => Math.max(0, ...state.views.map(v => turnCount(v.ep)));

async function fetchJson(url) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `İstek başarısız (${res.status})`);
  return data;
}

function setNotice(text) {
  const box = $('#replay-boards');
  box.innerHTML = '<div class="card replay-empty"></div>';
  box.firstChild.textContent = text;
  state.views = [];
  updateTransport();
}

// ───────── Board drawing and animation ─────────

function drawBoard(el, board, {last = [], cleared = []} = {}) {
  el.replaceChildren(...board.flatMap((row, r) => row.map((v, c) => {
    const id = r * SIZE + c;
    const tile = document.createElement('div');
    tile.className = 'tile';
    if (cleared.includes(id)) tile.classList.add('cleared');
    else if (last.includes(id)) tile.classList.add('last');
    const gem = document.createElement('span');
    gem.className = `gem ${TILE_NAMES[v]}`;
    tile.append(gem);
    return tile;
  })));
}

const finished = animation => animation.finished.catch(() => {});

async function animateSwap(el, a, b) {
  const tiles = el.children;
  const ra = tiles[a].getBoundingClientRect(), rb = tiles[b].getBoundingClientRect();
  const dx = rb.left - ra.left, dy = rb.top - ra.top;
  const options = {duration: ms(200), easing: 'ease-in-out', fill: 'forwards'};
  await Promise.all([
    finished(tiles[a].animate([{transform: 'none'}, {transform: `translate(${dx}px, ${dy}px)`}], options)),
    finished(tiles[b].animate([{transform: 'none'}, {transform: `translate(${-dx}px, ${-dy}px)`}], options)),
  ]);
}

async function animateClear(el, cells) {
  const tiles = el.children;
  await Promise.all(cells.map(id => finished(tiles[id].animate(
    [{opacity: 1, transform: 'scale(1)'}, {opacity: 0, transform: 'scale(.15)'}],
    {duration: ms(170), fill: 'forwards', easing: 'ease-in'}))));
}

async function animateFalls(el, falls) {
  const tiles = [...el.children];
  const bounds = el.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
  const layer = document.createElement('div');
  layer.className = 'motion-layer';
  el.append(layer);

  await Promise.all(falls.map(fall => {
    const distance = Math.floor(fall.to / SIZE) - fall.fromRow;
    if (!distance) return null;
    const tile = tiles[fall.to];
    const rect = tile.getBoundingClientRect();
    const piece = document.createElement('span');
    piece.className = 'moving-tile';
    Object.assign(piece.style, {
      left: `${rect.left - bounds.left - el.clientLeft}px`,
      top: `${rect.top - bounds.top - el.clientTop}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    piece.append(tile.firstChild.cloneNode(true));
    tile.firstChild.style.visibility = 'hidden';
    layer.append(piece);
    return finished(piece.animate(
      [{transform: `translateY(${-distance * (rect.height + gap)}px)`}, {transform: 'translateY(0)'}],
      {duration: ms(200 + distance * 24), easing: 'cubic-bezier(.35,0,.65,1)', fill: 'both'}));
  }));
  tiles.forEach(t => { if (t.firstChild) t.firstChild.style.visibility = ''; });
  layer.remove();
}

// ───────── Panels ─────────

function buildViews(episodes) {
  const root = $('#replay-boards');
  root.replaceChildren();
  state.views = episodes.map(ep => {
    const el = document.createElement('section');
    el.className = 'card replay-panel';
    el.innerHTML = `
      <header class="replay-head">
        <span class="replay-agent"><i class="swatch"></i><b></b></span>
        <span class="badge" data-role="badge"></span>
      </header>
      <div class="replay-stats">
        <span>Mavi <b data-role="collected">0</b><small>/ ${ep.goal}</small></span>
        <span>Kalan hamle <b data-role="moves">${ep.move_budget}</b></span>
      </div>
      <div class="progress"><div data-role="bar"></div></div>
      <div class="replay-board" role="img"></div>
      <p class="replay-move" data-role="move"></p>
      <p class="hint-text" data-role="decision"></p>
      <div class="choices" data-role="choices"></div>`;
    el.querySelector('.swatch').style.background = agentColor(ep.agent);
    el.querySelector('.replay-agent b').textContent = agentLabel(ep.agent);
    root.append(el);
    const q = Object.fromEntries([...el.querySelectorAll('[data-role]')].map(n => [n.dataset.role, n]));
    return {ep, el, q, board: el.querySelector('.replay-board')};
  });
}

function setCounters(view, collected, moves) {
  const {q, ep} = view;
  q.collected.textContent = collected;
  q.moves.textContent = moves;
  q.bar.style.width = `${Math.min(100, collected / ep.goal * 100)}%`;
}

function moveText(s, k) {
  if (k > s.total) return `Oyun ${s.total}. hamlede bitti.`;
  if (!s.turn) return 'Başlangıç tahtası';
  const chain = s.turn.frames.length;
  return `${s.n}. hamle · (${coord(s.turn.a)}) ↔ (${coord(s.turn.b)}) · ${s.gained ? `+${s.gained} mavi` : 'mavi yok'}${chain > 1 ? ` · ${chain}× zincir` : ''}`;
}

/** Move line, Jev metadata and top-probability chips for the turn being shown. */
function showMove(view, s, k) {
  const {q} = view;
  const decision = k <= s.total ? s.decision : null;
  q.move.textContent = moveText(s, k);
  q.decision.textContent = describeDecision(decision);
  q.choices.replaceChildren(...topChoices(decision).map(c => {
    const chip = document.createElement('span');
    chip.textContent = c.label;
    if (c.chosen) chip.className = 'chosen';
    return chip;
  }));
}

function updateInfo(view, k) {
  const {ep, q} = view;
  const s = stateAt(ep, k);
  setCounters(view, s.collected, s.moves);
  showMove(view, s, k);
  const won = ep.status === 'won';
  q.badge.textContent = s.finished
    ? `${STATUS_LABELS[ep.status] ?? ep.status} · ${won ? `${ep.moves_used} hamle` : `${ep.collected}/${ep.goal}`}`
    : '';
  q.badge.className = `badge ${s.finished ? (won ? 'won' : 'lost') : ''}`;
  view.board.setAttribute('aria-label', `${agentLabel(ep.agent)} tahtası, ${s.n}. hamleden sonra`);
}

function renderView(view, k) {
  const s = stateAt(view.ep, k);
  drawBoard(view.board, s.board, {last: s.turn && k <= s.total ? [s.turn.a, s.turn.b] : []});
  updateInfo(view, k);
}

async function animateTurn(view, k, alive) {
  const s = stateAt(view.ep, k);
  if (s.n !== k) return renderView(view, k); // this game already ended
  const {turn} = s;
  const before = stateAt(view.ep, k - 1);
  const last = [turn.a, turn.b];
  showMove(view, s, k);
  drawBoard(view.board, before.board, {last});
  await animateSwap(view.board, turn.a, turn.b);
  if (!alive()) return;
  let collected = before.collected;
  for (const frame of turn.frames) {
    drawBoard(view.board, frame.board, {last, cleared: frame.cells});
    await wait(ms(220));
    if (!alive()) return;
    await animateClear(view.board, frame.cells);
    if (!alive()) return;
    collected += frame.target;
    setCounters(view, collected, turn.moves);
    drawBoard(view.board, frame.after, {last});
    await animateFalls(view.board, frame.falls);
    if (!alive()) return;
  }
  renderView(view, k);
}

// ───────── Navigation ─────────

function updateTransport() {
  const max = maxTurn(), has = state.views.length > 0;
  const slider = $('#replay-slider');
  slider.max = max;
  slider.value = state.turn;
  slider.disabled = !has;
  $('#replay-turn').textContent = `${state.turn} / ${max}`;
  $('#replay-first').disabled = $('#replay-prev').disabled = !has || state.turn === 0;
  $('#replay-next').disabled = $('#replay-last').disabled = !has || state.animating || state.turn >= max;
  $('#replay-play').disabled = !has;
  $('#replay-play').textContent = state.playing ? 'Duraklat' : 'Oynat';
}

/** Show the state after `k` turns without animation. Stops playback and any running animation. */
function jump(k) {
  state.token++;
  state.playing = false;
  state.animating = false;
  state.turn = Math.min(Math.max(0, k), maxTurn());
  state.views.forEach(v => renderView(v, state.turn));
  updateTransport();
}

async function stepForward() {
  if (state.animating || state.turn >= maxTurn()) return;
  const token = state.token;
  const alive = () => token === state.token;
  state.animating = true;
  state.turn++;
  updateTransport();
  await Promise.all(state.views.map(v => animateTurn(v, state.turn, alive)));
  if (!alive()) return;
  state.animating = false;
  updateTransport();
}

async function togglePlay() {
  if (state.playing) {
    state.playing = false;
    return updateTransport();
  }
  if (state.turn >= maxTurn()) jump(0);
  const token = state.token;
  state.playing = true;
  updateTransport();
  while (state.playing && token === state.token && state.turn < maxTurn()) {
    await stepForward();
    if (token !== state.token || !state.playing) break;
    await wait(ms(350));
  }
  if (token === state.token) {
    state.playing = false;
    updateTransport();
  }
}

function onKey(event) {
  if ($('#view-replay').hidden || !state.views.length) return;
  if (event.target instanceof Element && event.target.closest('input, select, button, textarea')) return;
  if (event.key === 'ArrowRight') stepForward();
  else if (event.key === 'ArrowLeft') jump(state.turn - 1);
  else if (event.key === ' ') togglePlay();
  else return;
  event.preventDefault();
}

// ───────── Selection ─────────

function fillSelect(select, items, value) {
  select.replaceChildren(...items.map(([v, label]) => new Option(label, v, false, String(v) === String(value))));
}

const outcome = (agent, seed) => {
  const e = state.index.find(r => r.level === state.level && r.agent === agent && r.seed === seed);
  return e ? `${agentLabel(agent)} ${e.status === 'won' ? 'kazandı' : 'kaybetti'}` : '';
};

/** Re-derive level, agent and seed options from the run's index, keeping current choices where possible. */
function syncSelectors() {
  const levels = [...new Set(state.index.map(e => e.level))].sort((a, b) => a - b);
  if (!levels.includes(state.level)) state.level = levels[0] ?? null;
  $('#replay-levels').replaceChildren(...levels.map(level => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<b>${level}</b>`;
    b.append(LEVELS[level - 1]?.name ?? '');
    b.setAttribute('aria-pressed', level === state.level);
    b.onclick = () => { state.level = level; syncSelectors(); loadEpisodes(); };
    return b;
  }));

  const atLevel = state.index.filter(e => e.level === state.level);
  const present = [...new Set(atLevel.map(e => e.agent))];
  const agents = [...AGENT_ORDER.filter(a => present.includes(a)), ...present.filter(a => !AGENT_ORDER.includes(a))];
  let [a, b] = state.agents;
  if (!agents.includes(a)) a = agents.at(-1) ?? null;
  if (b === a || (b && !agents.includes(b))) b = null;
  if (b === null && state.agents[1] !== '') b = agents.includes('greedy') && a !== 'greedy' ? 'greedy' : agents.find(x => x !== a) ?? null;
  state.agents = [a, b];
  fillSelect($('#replay-agent-a'), agents.map(x => [x, agentLabel(x)]), a);
  fillSelect($('#replay-agent-b'), [['', '— Yok (tek tahta)'], ...agents.filter(x => x !== a).map(x => [x, agentLabel(x)])], b ?? '');

  const has = (agent, seed) => atLevel.some(e => e.agent === agent && e.seed === seed);
  const seeds = [...new Set(atLevel.map(e => e.seed))].filter(s => has(a, s) && (!b || has(b, s))).sort((x, y) => x - y);
  if (!seeds.includes(state.seed)) state.seed = seeds[0] ?? null;
  fillSelect($('#replay-seed'), seeds.map(s => [s, [s, outcome(a, s), b && outcome(b, s)].filter(Boolean).join(' · ')]), state.seed);
}

async function fetchEpisode(agent) {
  const key = `${state.runId}|${state.level}|${agent}|${state.seed}`;
  if (!state.episodeCache.has(key)) {
    const params = new URLSearchParams({run: state.runId, level: state.level, agent, seed: state.seed});
    state.episodeCache.set(key, fetchJson(`/api/replay?${params}`).catch(e => {
      state.episodeCache.delete(key);
      throw e;
    }));
  }
  return state.episodeCache.get(key);
}

function updateMeta() {
  const [a, b] = state.views.map(v => v.ep);
  const meta = $('#replay-meta');
  const jumpButton = $('#replay-diverge');
  jumpButton.hidden = true;
  if (!a) return void (meta.textContent = '');
  const base = `Seviye ${a.level}, seed ${a.seed}, gözlem: ${a.mode}.`;
  if (!b) return void (meta.textContent = base);
  const d = firstDifference(a, b);
  meta.textContent = `${base} İki ajan aynı başlangıç tahtası ve aynı yeni taş kaynağıyla oynadı. ` + (
    d === null ? 'Oyunlar birebir aynı.'
      : d === 1 ? 'İlk hamleden itibaren farklı oynadılar, bu yüzden tahtalar hemen ayrıştı.'
        : `İlk ${d - 1} hamle aynı; ${d}. hamlede ayrıştılar.`);
  if (d > 1) {
    jumpButton.hidden = false;
    jumpButton.onclick = () => jump(d - 1);
  }
}

async function loadEpisodes() {
  const token = ++state.token;
  state.playing = false;
  state.animating = false;
  const agents = state.agents.filter(Boolean);
  if (!state.runId || state.level == null || state.seed == null || !agents.length) {
    return setNotice('Bu seçim için kayıtlı oyun yok.');
  }
  $('#replay-meta').textContent = 'Yükleniyor…';
  try {
    const episodes = await Promise.all(agents.map(fetchEpisode));
    if (token !== state.token) return;
    buildViews(episodes);
    jump(0);
    updateMeta();
  } catch (e) {
    if (token === state.token) setNotice(e.message);
  }
}

async function selectRun(id) {
  state.runId = id;
  state.index = [];
  const token = ++state.token;
  setNotice('Yükleniyor…');
  try {
    const index = await fetchJson(`/api/replays?run=${encodeURIComponent(id)}`);
    if (token !== state.token) return;
    state.index = index;
    syncSelectors();
    await loadEpisodes();
  } catch (e) {
    if (token === state.token) setNotice(e.message);
  }
}

/** Called when the tab opens: refresh the list of saved runs and load the first one once. */
export async function refreshReplayRuns() {
  try {
    state.runs = await fetchJson('/api/results');
  } catch {
    state.runs = [];
  }
  const ids = state.runs.map(r => r.id);
  const preferred = ids.includes(state.runId) ? state.runId : ids.at(-1) ?? null;
  fillSelect($('#replay-run'), state.runs.map(r => [r.id, r.id]), preferred);
  if (!preferred) return setNotice('Kayıtlı oyun bulunamadı. Sunucuyu npm start ile başlat ya da npm run evaluate ile bir benchmark oluştur.');
  if (preferred !== state.runId) await selectRun(preferred);
}

export function initReplay() {
  $('#replay-run').onchange = e => selectRun(e.target.value);
  $('#replay-agent-a').onchange = e => { state.agents[0] = e.target.value; syncSelectors(); loadEpisodes(); };
  $('#replay-agent-b').onchange = e => { state.agents[1] = e.target.value || ''; syncSelectors(); loadEpisodes(); };
  $('#replay-seed').onchange = e => { state.seed = Number(e.target.value); loadEpisodes(); };
  $('#replay-first').onclick = () => jump(0);
  $('#replay-prev').onclick = () => jump(state.turn - 1);
  $('#replay-next').onclick = stepForward;
  $('#replay-last').onclick = () => jump(maxTurn());
  $('#replay-play').onclick = togglePlay;
  $('#replay-slider').oninput = e => jump(Number(e.target.value));
  $('#replay-speed').onchange = e => { state.speed = Number(e.target.value); };
  document.addEventListener('keydown', onKey);
  updateTransport();
}
