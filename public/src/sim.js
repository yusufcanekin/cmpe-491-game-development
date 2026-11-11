import {LEVELS} from './engine.js';
import {AGENTS} from './agents.js';
import {seedList, summarize} from './simulate.js';
import {renderChart, renderTable, toCsv, AGENT_LABELS} from './chart.js';

const $ = s => document.querySelector(s);
const WORKERS = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));

const state = {
  sessionRuns: [],   // {id, label, meta, summary}
  savedRuns: [],     // from /api/results
  current: null,     // {workers, cancelled, ...}
};

// ───────── Tooltip ─────────

const tooltip = {
  show(event, html) {
    const el = $('#tooltip');
    el.innerHTML = html;
    el.hidden = false;
    const {innerWidth} = window;
    const x = Math.min(event.clientX + 14, innerWidth - el.offsetWidth - 8);
    el.style.left = `${x}px`;
    el.style.top = `${event.clientY - el.offsetHeight - 12}px`;
  },
  hide() { $('#tooltip').hidden = true; },
};

// ───────── Form ─────────

function checkbox(name, value, label, checked, swatch) {
  return `<label><input type="checkbox" name="${name}" value="${value}" ${checked ? 'checked' : ''}>
    ${swatch ? `<i class="swatch" style="background:var(--s-${value})"></i>` : ''}${label}</label>`;
}

function buildForm() {
  $('#sim-levels').innerHTML = LEVELS.map((l, i) => checkbox('level', i, `${i + 1} · ${l.name}`, true)).join('');
  $('#sim-agents').innerHTML = Object.entries(AGENTS).map(([id, a]) => checkbox('agent', id, a.label, true, true)).join('');
}

function readForm() {
  const levels = [...document.querySelectorAll('input[name="level"]:checked')].map(i => Number(i.value));
  const agents = [...document.querySelectorAll('input[name="agent"]:checked')].map(i => i.value);
  const trials = Math.round(Number($('#sim-trials').value));
  const rollouts = Math.round(Number($('#sim-rollouts').value));
  if (!levels.length || !agents.length) throw new Error('En az bir seviye ve bir ajan seç.');
  if (!(trials >= 1 && trials <= 500)) throw new Error('Deneme sayısı 1–500 arasında olmalı.');
  if (!(rollouts >= 1 && rollouts <= 64)) throw new Error('Rollout sayısı 1–64 arasında olmalı.');
  return {levels, agents, trials, rollouts};
}

function setRunning(running) {
  $('#sim-run').disabled = running;
  $('#sim-cancel').disabled = !running;
  document.querySelectorAll('#sim-form input').forEach(i => { i.disabled = running; });
  $('#sim-progress').hidden = false;
}

// ───────── Running ─────────

const formatDuration = ms => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} sn` : `${Math.floor(s / 60)} dk ${s % 60} sn`;
};

function runSimulation(config) {
  const jobs = [];
  for (const level of config.levels) for (const agent of config.agents) for (const seed of seedList(config.trials)) {
    jobs.push({jobId: jobs.length, level, agent, seed, mcRollouts: config.rollouts});
  }
  const results = [];
  const started = performance.now();
  const run = {cancelled: false, workers: []};
  state.current = run;
  setRunning(true);

  const updateProgress = () => {
    const done = results.length, total = jobs.length;
    const elapsed = performance.now() - started;
    const eta = done ? elapsed / done * (total - done) : null;
    $('#sim-bar').style.width = `${done / total * 100}%`;
    $('#sim-progress-text').textContent = `${done} / ${total} oyun · ${formatDuration(elapsed)}${eta != null && done < total ? ` · ~${formatDuration(eta)} kaldı` : ''}`;
  };
  updateProgress();

  return new Promise(resolve => {
    let next = 0, finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      run.workers.forEach(w => w.terminate());
      state.current = null;
      setRunning(false);
      resolve({results, elapsed: performance.now() - started, cancelled: run.cancelled, total: jobs.length});
    };
    const dispatch = worker => {
      if (next < jobs.length) worker.postMessage(jobs[next++]);
    };
    run.finish = finish;
    for (let i = 0; i < Math.min(WORKERS, jobs.length); i++) {
      const worker = new Worker(new URL('./sim-worker.js', import.meta.url), {type: 'module'});
      worker.onmessage = ({data}) => {
        if (run.cancelled) return;
        results.push(data.result);
        updateProgress();
        if (results.length === jobs.length) return finish();
        dispatch(worker);
      };
      worker.onerror = e => { run.cancelled = true; $('#sim-progress-text').textContent = `Hata: ${e.message}`; finish(); };
      run.workers.push(worker);
      dispatch(worker);
    }
  });
}

async function onSubmit(event) {
  event.preventDefault();
  if (state.current) return;
  let config;
  try { config = readForm(); } catch (e) { $('#sim-progress').hidden = false; $('#sim-progress-text').textContent = e.message; return; }

  const {results, elapsed, cancelled, total} = await runSimulation(config);
  if (!results.length) return;
  results.sort((a, b) => a.level - b.level || a.agent.localeCompare(b.agent) || a.seed - b.seed);
  const time = new Date().toLocaleTimeString('tr-TR', {hour: '2-digit', minute: '2-digit'});
  const run = {
    id: `session-${Date.now()}`,
    label: `Bu oturum · ${time}${cancelled ? ' (yarıda)' : ''}`,
    meta: `${config.agents.map(a => AGENT_LABELS[a]).join(', ')} · seviye başına ${config.trials} deneme · MC ${config.rollouts} rollout · ${results.length}/${total} oyun, ${formatDuration(elapsed)}`,
    summary: summarize(results),
  };
  state.sessionRuns.unshift(run);
  renderSourceOptions(run.id);
  showRun(run.id);
}

function onCancel() {
  if (!state.current) return;
  state.current.cancelled = true;
  state.current.finish();
}

// ───────── Results viewer ─────────

function allRuns() { return [...state.sessionRuns, ...state.savedRuns]; }

function describeSaved(run) {
  const c = run.config ?? {};
  const parts = [
    (c.agents ?? []).map(a => AGENT_LABELS[a] ?? a).join(', '),
    c.trials && `seviye başına ${c.trials} deneme`,
    c.mode && `gözlem: ${c.mode}`,
    c.mc_rollouts && `MC ${c.mc_rollouts} rollout`,
    c.agents?.includes('jev') && c.requested_model && `model: ${c.requested_model}`,
  ];
  return `results/${run.id} · ` + parts.filter(Boolean).join(' · ');
}

function renderSourceOptions(selectedId) {
  const select = $('#result-source');
  const option = (run, label) => `<option value="${run.id}" ${run.id === selectedId ? 'selected' : ''}>${label}</option>`;
  select.innerHTML = [
    state.sessionRuns.length ? `<optgroup label="Bu oturum">${state.sessionRuns.map(r => option(r, r.label)).join('')}</optgroup>` : '',
    state.savedRuns.length ? `<optgroup label="Kayıtlı benchmarklar">${state.savedRuns.map(r => option(r, r.id)).join('')}</optgroup>` : '',
  ].join('') || '<option value="">Sonuç yok</option>';
}

function showRun(id) {
  const run = allRuns().find(r => r.id === id);
  const rows = run?.summary ?? [];
  $('#result-meta').textContent = run ? (run.meta ?? describeSaved(run)) : '';
  renderChart($('#chart'), rows, tooltip);
  renderTable($('#summary-table'), rows);
  $('#export-csv').disabled = !rows.length;
}

function exportCsv() {
  const id = $('#result-source').value;
  const run = allRuns().find(r => r.id === id);
  if (!run) return;
  const url = URL.createObjectURL(new Blob([toCsv(run.summary)], {type: 'text/csv'}));
  Object.assign(document.createElement('a'), {href: url, download: `${run.id}-summary.csv`}).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function refreshSavedRuns() {
  try {
    const res = await fetch('/api/results');
    state.savedRuns = res.ok ? await res.json() : [];
  } catch {
    state.savedRuns = [];
  }
  const current = $('#result-source').value;
  const preferred = allRuns().some(r => r.id === current) ? current : (state.sessionRuns[0] ?? state.savedRuns.at(-1))?.id;
  renderSourceOptions(preferred);
  showRun(preferred);
}

export function initSim() {
  buildForm();
  $('#sim-form').onsubmit = onSubmit;
  $('#sim-cancel').onclick = onCancel;
  $('#result-source').onchange = e => showRun(e.target.value);
  $('#export-csv').onclick = exportCsv;
  renderChart($('#chart'), [], tooltip);
}
