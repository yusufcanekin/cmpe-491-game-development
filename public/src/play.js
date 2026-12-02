import {attachSwipe} from './swipe.js';
import {Game, LEVELS, SIZE} from './engine.js';
import {observe, monteCarloPolicy, ppoChoice, TILE_NAMES} from './agents.js';
import {sendSession} from './telemetry.js';

const $ = s => document.querySelector(s);
const wait = ms => new Promise(r => setTimeout(r, ms));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const coord = i => `${Math.floor(i / SIZE) + 1},${i % SIZE + 1}`;

const TILE_LABELS = ['mavi damla', 'mercan daire', 'sarı elmas', 'yeşil yaprak', 'mor kristal'];
// Levels 4–15 tagged by greedy held-out completion (≥70% Kolay, 30–70% Orta, <30% Zor).
const LEVEL_TAGS = ['Başlangıç', 'Orta', 'Zor',
  'Kolay', 'Kolay', 'Kolay', 'Kolay', 'Orta', 'Orta', 'Orta', 'Orta', 'Orta', 'Zor', 'Zor', 'Zor'];
const AGENT_INFO = {
  greedy: 'Anında en çok maviyi patlatan hamleyi seçer. Ücretsiz, anlık.',
  mc: 'Her aday hamle için 8 olası geleceği simüle eder, kazanma oranı en yüksek hamleyi seçer.',
  ppo: 'Eğitilmiş MaskablePPO sinir ağı ile ham tahtadan hamle seçer. Ücretsiz, anlık.',
  jev: 'Kararı dış modele sorar. Her hamle bir ücretli API isteğidir.',
};
const ACTOR_NAMES = {human: 'Sen', greedy: 'Greedy', mc: 'Monte Carlo', ppo: 'PPO (DRL)', jev: 'Jev'};

let cancelDrag = () => {};

const state = {
  game: null,
  selected: null,
  busy: false,      // an animation or decision is in progress
  auto: false,      // autoplay loop running
  token: 0,         // bumps on restart; stale async work checks it and bails out
  decisions: [],
  mcPolicy: null,
  lastMove: [],
  hints: 0,
  startedAt: 0,
  sessionId: null,
  reported: false,  // this game's row was already sent
};

/** Send the current game once: when it ends, or as 'abandoned' if left after at least one move. */
function report({abandoned = false} = {}) {
  const {game} = state;
  if (state.reported || !game.turns.length || (!abandoned && game.status === 'playing')) return;
  state.reported = true;
  sendSession({game, decisions: state.decisions, hints: state.hints, startedAt: state.startedAt,
    sessionId: state.sessionId, abandoned: game.status === 'playing'});
}

// ───────── Rendering ─────────

function render(board = state.game.board, {hint = []} = {}) {
  cancelDrag();
  const {game} = state;
  const playing = game.status === 'playing';
  const tiles = board.flatMap((row, r) => row.map((v, c) => {
    const id = r * SIZE + c;
    const tile = document.createElement('button');
    tile.className = 'tile';
    if (state.selected === id) tile.classList.add('selected');
    if (hint.includes(id)) tile.classList.add('hint');
    else if (state.lastMove.includes(id) && !state.busy) tile.classList.add('last');
    tile.setAttribute('aria-label', `${r + 1}. satır ${c + 1}. sütun: ${TILE_LABELS[v]}`);
    tile.setAttribute('aria-pressed', state.selected === id);
    tile.disabled = state.busy || state.auto || !playing;
    tile.onclick = () => onTileClick(id);
    const gem = document.createElement('span');
    gem.className = `gem ${TILE_NAMES[v]}`;
    tile.append(gem);
    return tile;
  }));
  $('#board').replaceChildren(...tiles);

  $('#progress').textContent = game.collected;
  $('#goal').textContent = `/ ${game.goal}`;
  $('#moves').textContent = game.moves;
  $('#seed').textContent = game.seed;
  $('#bar').style.width = `${Math.min(100, game.collected / game.goal * 100)}%`;

  renderControls();
  renderResult();
}

function renderControls() {
  const {game, busy, auto} = state;
  const playing = game.status === 'playing';
  const agent = $('#agent-select').value;
  $('#agent-step').disabled = busy || auto || !playing;
  $('#hint').disabled = busy || auto || !playing;
  $('#agent-auto').disabled = !playing && !auto;
  $('#agent-auto').textContent = auto ? 'Durdur' : 'Otomatik oyna';
  $('#agent-select').disabled = auto;
  $('#jev-mode').disabled = auto;
  $('#jev-mode').hidden = agent !== 'jev';
}

function renderResult() {
  const {game, busy} = state;
  const box = $('#result');
  box.hidden = busy || game.status === 'playing';
  if (box.hidden) return;
  const won = game.status === 'won';
  box.classList.toggle('won', won);
  $('#result-title').textContent = won ? 'Seviye tamamlandı' : game.status === 'dead' ? 'Geçerli hamle kalmadı' : 'Hamleler bitti';
  $('#result-text').textContent = won
    ? `${game.collected} mavi toplandı, ${game.moves} hamle kaldı.`
    : `${game.collected} / ${game.goal} mavi toplandı.`;
}

function renderLevels() {
  const buttons = LEVELS.map((level, i) => {
    const b = document.createElement('button');
    b.innerHTML = `<b>${i + 1}</b>${LEVEL_TAGS[i]}`;
    b.setAttribute('aria-pressed', state.game?.level === i);
    b.onclick = () => start(i);
    return b;
  });
  $('#levels').replaceChildren(...buttons);
  const level = LEVELS[state.game.level];
  $('#level-info').textContent = `${level.name}: ${level.moves} hamlede ${level.goal} mavi topla.`;
}

function addLogEntry({actor, a, b, gained, chain}) {
  const li = document.createElement('li');
  const turn = state.game.turns.length;
  li.innerHTML = `<span class="turn">${turn}</span>
    <span class="who">${ACTOR_NAMES[actor]}<small>(${coord(a)}) ↔ (${coord(b)})${chain > 1 ? ` · ${chain}× zincir` : ''}</small></span>
    <span class="gain">${gained ? `+${gained}` : '—'}</span>`;
  $('#log').prepend(li);
  $('#log-count').textContent = turn;
  $('#log-empty').hidden = true;
}

function setMessage(text) { $('#message').textContent = text; }

// ───────── Animation ─────────

async function animateClear(cells) {
  const tiles = $('#board').children;
  await Promise.all(cells.map(id => tiles[id].animate(
    [{opacity: 1, transform: 'scale(1)'}, {opacity: 0, transform: 'scale(.15)'}],
    {duration: reducedMotion() ? 0 : 150, fill: 'forwards', easing: 'ease-in'}).finished));
}

async function animateFalls(frame) {
  render(frame.after);
  const board = $('#board');
  const tiles = [...board.children];
  const bounds = board.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(board).rowGap) || 0;
  const layer = document.createElement('div');
  layer.className = 'motion-layer';
  board.append(layer);

  const animations = frame.falls.map(fall => {
    const distance = Math.floor(fall.to / SIZE) - fall.fromRow;
    if (!distance) return null;
    const tile = tiles[fall.to];
    const rect = tile.getBoundingClientRect();
    const piece = document.createElement('span');
    piece.className = 'moving-tile';
    Object.assign(piece.style, {
      left: `${rect.left - bounds.left - board.clientLeft}px`,
      top: `${rect.top - bounds.top - board.clientTop}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    piece.append(tile.firstChild.cloneNode(true));
    tile.firstChild.style.visibility = 'hidden';
    layer.append(piece);
    return piece.animate(
      [{transform: `translateY(${-distance * (rect.height + gap)}px)`}, {transform: 'translateY(0)'}],
      {duration: reducedMotion() ? 0 : 180 + distance * 22, easing: 'cubic-bezier(.35,0,.65,1)', fill: 'both'}).finished;
  });
  await Promise.all(animations);
  if (layer.isConnected) {
    tiles.forEach(t => { if (t.firstChild) t.firstChild.style.visibility = ''; });
    layer.remove();
  }
}

// ───────── Moves ─────────

/** Play a swap with animation. Returns false if the swap was illegal or the game was restarted. */
async function playMove(a, b, actor, decision = null) {
  const {game} = state;
  const frames = game.play(a, b);
  state.selected = null;
  if (!frames) {
    setMessage('Bu takas eşleşme oluşturmuyor. Başka bir çift dene.');
    render();
    return false;
  }
  const token = state.token;
  state.decisions.push({turn: game.turns.length, actor, ...(decision ?? {})});
  state.busy = true;
  state.lastMove = [a, b];
  for (const frame of frames) {
    render(frame.board);
    await wait(80);
    if (token !== state.token) return false;
    await animateClear(frame.cells);
    if (token !== state.token) return false;
    await animateFalls(frame);
    await wait(40);
    if (token !== state.token) return false;
  }
  state.busy = false;
  const gained = frames.reduce((n, f) => n + f.target, 0);
  addLogEntry({actor, a, b, gained, chain: frames.length});
  setMessage(gained ? `+${gained} mavi${frames.length > 1 ? ` · ${frames.length}× zincir` : ''}` : 'Mavi toplanmadı.');
  render();
  report();
  return true;
}

function onTileClick(id) {
  if (state.busy || state.auto) return;
  const prev = state.selected;
  if (prev === null || prev === id) {
    state.selected = prev === id ? null : id;
    return render();
  }
  const adjacent = Math.abs(Math.floor(prev / SIZE) - Math.floor(id / SIZE)) + Math.abs(prev % SIZE - id % SIZE) === 1;
  if (!adjacent) {
    state.selected = id;
    return render();
  }
  playMove(prev, id, 'human');
}

// ───────── Agents ─────────

async function decide(agent) {
  const {game} = state;
  if (agent === 'greedy') {
    const a = game.greedy();
    return {action: a, decision: {provider: 'greedy'}};
  }
  if (agent === 'mc') {
    await wait(0); // let the "thinking" message paint before the synchronous rollouts
    const id = state.mcPolicy(observe(game, 'raw'));
    return {action: game.actions().find(a => a.id === id), decision: {provider: 'mc', rollouts: 8}};
  }
  if (agent === 'ppo') {
    const id = ppoChoice(observe(game, 'raw'));
    return {action: game.actions().find(a => a.id === id), decision: {provider: 'ppo'}};
  }
  const mode = $('#jev-mode').value;
  const response = await fetch('/api/jev', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({board: game.board, level: game.level, moves: game.moves, collected: game.collected, mode}),
  });
  const decision = await response.json();
  if (!response.ok) throw new Error(decision.error || 'Jev isteği başarısız');
  const action = game.actions().find(a => a.id === decision.action_id);
  if (!action) throw new Error('Jev geçersiz hamle döndürdü');
  return {action, decision: {observation_mode: mode, ...decision}};
}

async function agentStep() {
  if (state.busy || state.game.status !== 'playing') return false;
  const agent = $('#agent-select').value;
  const token = state.token;
  state.busy = true;
  state.selected = null;
  render();
  setMessage(`${ACTOR_NAMES[agent]} düşünüyor…`);
  try {
    const {action, decision} = await decide(agent);
    if (token !== state.token) return false;
    state.busy = false;
    if (agent === 'jev') {
      $('#agent-info').textContent = `${decision.resolved_model || 'Tek geçerli hamle'} · ${decision.latency_ms} ms · ${decision.usage?.input_tokens ?? 0} giriş token`;
    }
    return await playMove(action.a, action.b, agent, decision);
  } catch (e) {
    if (token !== state.token) return false;
    state.busy = false;
    state.auto = false;
    render();
    setMessage(e.message);
    return false;
  }
}

async function toggleAuto() {
  if (state.auto) {
    state.auto = false;
    return renderControls();
  }
  if (state.busy || state.game.status !== 'playing') return;
  state.auto = true;
  render();
  const token = state.token;
  while (state.auto && token === state.token && state.game.status === 'playing') {
    if (!await agentStep()) break;
  }
  if (token === state.token) {
    state.auto = false;
    render();
  }
}

function showHint() {
  const a = state.game.greedy();
  if (!a) return;
  state.hints++;
  state.selected = null;
  render(undefined, {hint: [a.a, a.b]});
  setMessage('İşaretli iki taşı değiştirmeyi dene (greedy önerisi).');
}

function downloadTrace() {
  const {game, decisions} = state;
  const blob = new Blob([JSON.stringify({...game.trace(), decisions}, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), {href: url, download: `mavi-hasat-L${game.level + 1}-${Date.now()}.json`});
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ───────── Lifecycle ─────────

function start(level = state.game?.level ?? 0) {
  if (state.game) report({abandoned: true});
  state.token++;
  Object.assign(state, {game: new Game(level), selected: null, busy: false, auto: false, decisions: [], lastMove: [],
    hints: 0, startedAt: Date.now(), sessionId: crypto.randomUUID(), reported: false});
  state.mcPolicy = monteCarloPolicy(state.game.seed, {rollouts: 8});
  $('#log').replaceChildren();
  $('#log-count').textContent = 0;
  $('#log-empty').hidden = false;
  setMessage('Taşı komşusuna doğru kaydır veya iki komşu taşı seç.');
  renderLevels();
  render();
}

function updateAgentInfo() {
  $('#agent-info').textContent = AGENT_INFO[$('#agent-select').value];
  renderControls();
}

export function initPlay() {
  cancelDrag = attachSwipe($('#board'), {
    canInteract: () => !state.busy && !state.auto && state.game?.status === 'playing',
    onSwipe: (a, b) => playMove(a, b, 'human'),
  });
  $('#agent-select').onchange = updateAgentInfo;
  $('#agent-step').onclick = agentStep;
  $('#agent-auto').onclick = toggleAuto;
  $('#hint').onclick = showHint;
  $('#reset').onclick = () => start();
  $('#again').onclick = () => start();
  $('#download').onclick = downloadTrace;
  addEventListener('pagehide', () => report({abandoned: true}));
  start(0);
  updateAgentInfo();
}

export function setJevAvailable(available) {
  const option = $('#agent-select option[value="jev"]');
  option.disabled = !available;
  option.textContent = available ? 'Jev (canlı API)' : 'Jev (anahtar yok)';
  if (!available && $('#agent-select').value === 'jev') $('#agent-select').value = 'greedy';
  updateAgentInfo();
}
