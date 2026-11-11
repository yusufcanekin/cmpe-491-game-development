// Local static server + same-origin API. Only public/ is served; the Jev key never leaves this process.
import http from 'node:http';
import {readFile, readdir} from 'node:fs/promises';
import {resolve, extname, join} from 'node:path';
import {Game, LEVELS, SIZE, COLORS} from '../public/src/engine.js';
import {observe} from '../public/src/agents.js';
import {chooseJev} from '../server/jev.js';
import {loadRun, episodeIndex, findEpisode} from '../server/replays.js';

try { process.loadEnvFile('.env'); } catch (e) { if (e.code !== 'ENOENT') throw e; }

const PUBLIC_DIR = resolve('public');
const RESULTS_DIR = resolve('results');
const PORT = Number(process.env.PORT || 4911);
const CALL_LIMIT = 120;
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml'};

let jevPending = false, jevCalls = 0;

const sendJson = (res, status, data) => {
  res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(data));
};

const isSameOrigin = req => [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`].includes(req.headers.origin);

async function readBody(req, limit = 8192) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('Request too large');
  }
  return JSON.parse(body);
}

function gameFromInput(input) {
  const level = LEVELS[input.level];
  const validBoard = Array.isArray(input.board) && input.board.length === SIZE && input.board.every(row =>
    Array.isArray(row) && row.length === SIZE && row.every(v => Number.isInteger(v) && v >= 0 && v < COLORS));
  if (!Number.isInteger(input.level) || !level || !validBoard ||
      !Number.isInteger(input.moves) || input.moves < 1 || input.moves > level.moves ||
      !Number.isInteger(input.collected) || input.collected < 0 || input.collected >= level.goal ||
      !['raw', 'effects'].includes(input.mode)) {
    throw new Error('Invalid game state');
  }
  const game = new Game(input.level);
  Object.assign(game, {board: input.board, moves: input.moves, collected: input.collected});
  if (game.matches().length || game.status !== 'playing') throw new Error('Board must be stable and playable');
  return game;
}

async function handleJev(req, res) {
  // Only the local UI can trigger billed requests.
  if (!isSameOrigin(req)) return sendJson(res, 403, {error: 'Same-origin request required'});
  if (jevPending) return sendJson(res, 429, {error: 'A Jev decision is already pending'});
  if (jevCalls >= CALL_LIMIT) return sendJson(res, 429, {error: `${CALL_LIMIT}-call demo limit reached. Restart the server to reset.`});
  jevPending = true;
  try {
    const input = await readBody(req);
    const observation = observe(gameFromInput(input), input.mode);
    jevCalls++;
    sendJson(res, 200, await chooseJev(observation));
  } catch (e) {
    sendJson(res, 400, {error: e.message});
  } finally {
    jevPending = false;
  }
}

function parseCsv(text) {
  const [header, ...rows] = text.trim().split('\n').map(line => line.split(','));
  return rows.map(cells => Object.fromEntries(header.map((key, i) => {
    const v = cells[i];
    return [key, v === '' ? null : Number.isNaN(Number(v)) ? v : Number(v)];
  })));
}

/** Saved benchmark runs: every results/<name>/ with a summary.csv. */
async function listResults() {
  let dirs = [];
  try { dirs = await readdir(RESULTS_DIR, {withFileTypes: true}); } catch { return []; }
  const runs = [];
  for (const dir of dirs.filter(d => d.isDirectory())) {
    try {
      const summary = parseCsv(await readFile(join(RESULTS_DIR, dir.name, 'summary.csv'), 'utf8'));
      const config = JSON.parse(await readFile(join(RESULTS_DIR, dir.name, 'config.json'), 'utf8').catch(() => '{}'));
      runs.push({id: dir.name, config, summary});
    } catch { /* not a finished run */ }
  }
  return runs.sort((a, b) => a.id.localeCompare(b.id));
}

/** GET /api/replays?run=<id> lists episodes; GET /api/replay?run=<id>&level=&agent=&seed= returns one full trace. */
async function handleReplays(res, url, single) {
  const params = url.searchParams;
  let episodes;
  try {
    episodes = await loadRun(RESULTS_DIR, params.get('run'));
  } catch {
    return sendJson(res, 404, {error: 'Kayıtlı benchmark bulunamadı'});
  }
  if (!single) return sendJson(res, 200, episodeIndex(episodes));
  const episode = findEpisode(episodes, {level: Number(params.get('level')), agent: params.get('agent'), seed: Number(params.get('seed'))});
  return episode ? sendJson(res, 200, episode) : sendJson(res, 404, {error: 'Bu seçim için kayıtlı oyun yok'});
}

async function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
  try {
    const path = resolve(PUBLIC_DIR, '.' + decodeURIComponent(url.pathname));
    if (path !== PUBLIC_DIR && !path.startsWith(PUBLIC_DIR + '/')) return res.writeHead(403).end();
    const file = path === PUBLIC_DIR ? join(PUBLIC_DIR, 'index.html') : path;
    const content = await readFile(file);
    res.writeHead(200, {'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && url.pathname === '/api/jev') return handleJev(req, res);
  if (req.method === 'GET' && url.pathname === '/api/status') {
    return sendJson(res, 200, {jev: Boolean(process.env.JEV_API_KEY), model: process.env.JEV_MODEL || 'jev-latest', calls: jevCalls, callLimit: CALL_LIMIT});
  }
  if (req.method === 'GET' && url.pathname === '/api/results') return sendJson(res, 200, await listResults());
  if (req.method === 'GET' && url.pathname === '/api/replays') return handleReplays(res, url, false);
  if (req.method === 'GET' && url.pathname === '/api/replay') return handleReplays(res, url, true);
  return serveStatic(req, res, url);
});

server.on('error', e => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.error(`Port ${PORT} is already in use (is another "npm start" running?). Stop it, or run with PORT=<other> npm start.`);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Mavi Hasat: http://127.0.0.1:${PORT} · Jev ${process.env.JEV_API_KEY ? 'configured' : 'not configured'}`);
});
