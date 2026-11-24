export const SIZE = 7;
export const COLORS = 5;
export const BLUE = 0;

export const LEVELS = [
  {name: 'İlk hasat', goal: 24, moves: 20, seed: 491},
  {name: 'Mavi mevsim', goal: 36, moves: 22, seed: 1247},
  {name: 'Sonbahar', goal: 45, moves: 23, seed: 8712},
  {name: 'Çiy damlası', goal: 20, moves: 18, seed: 3301},
  {name: 'Nehir kıyısı', goal: 26, moves: 26, seed: 5519},
  {name: 'Göl başı', goal: 30, moves: 28, seed: 7043},
  {name: 'Yağmur sonrası', goal: 34, moves: 27, seed: 9157},
  {name: 'Mavi tarla', goal: 28, moves: 22, seed: 11273},
  {name: 'Sis vadisi', goal: 38, moves: 33, seed: 13469},
  {name: 'Gece yarısı', goal: 32, moves: 20, seed: 15601},
  {name: 'Buzul', goal: 42, moves: 25, seed: 17837},
  {name: 'Dolu fırtınası', goal: 40, moves: 30, seed: 19991},
  {name: 'Derin su', goal: 46, moves: 28, seed: 22123},
  {name: 'Okyanus', goal: 50, moves: 26, seed: 24359},
  {name: 'Son hasat', goal: 48, moves: 28, seed: 26591},
];

export class Game {
  constructor(level = 0, seed = LEVELS[level].seed) {
    this.level = level;
    this.seed = seed;
    this.rng = seed >>> 0;
    this.goal = LEVELS[level].goal;
    this.moves = LEVELS[level].moves;
    this.collected = 0;
    this.turns = [];
    this.board = Array.from({length: SIZE}, () => Array(SIZE).fill(0));
    // Fill without initial runs of three; retry (continuing the RNG stream) until a legal swap exists.
    do {
      for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
        const choices = [0, 1, 2, 3, 4].filter(x =>
          !(c > 1 && this.board[r][c - 1] === x && this.board[r][c - 2] === x) &&
          !(r > 1 && this.board[r - 1][c] === x && this.board[r - 2][c] === x));
        this.board[r][c] = choices[Math.floor(this.random() * choices.length)];
      }
    } while (!this.actions().length);
  }

  /** Lightweight copy for simulation: no history, independent refill stream. */
  static fromState({board, moves, goal, collected = 0, rng = 0, level = 0}) {
    const g = Object.create(Game.prototype);
    Object.assign(g, {level, seed: rng, rng: rng >>> 0, goal, moves, collected, turns: [], board: board.map(r => r.slice())});
    return g;
  }

  // Mulberry32
  random() {
    this.rng = (this.rng + 0x6D2B79F5) >>> 0;
    let t = this.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Cells in runs of 3+, in row-major discovery order (horizontal run first, then vertical). */
  matches() {
    const b = this.board;
    // Run length to the right / downward, starting at each cell.
    const right = new Uint8Array(SIZE * SIZE), down = new Uint8Array(SIZE * SIZE);
    for (let r = SIZE - 1; r >= 0; r--) for (let c = SIZE - 1; c >= 0; c--) {
      const i = r * SIZE + c;
      right[i] = c < SIZE - 1 && b[r][c + 1] === b[r][c] ? right[i + 1] + 1 : 1;
      down[i] = r < SIZE - 1 && b[r + 1][c] === b[r][c] ? down[i + SIZE] + 1 : 1;
    }
    const seen = new Uint8Array(SIZE * SIZE), found = [];
    const add = i => { if (!seen[i]) { seen[i] = 1; found.push(i); } };
    for (let i = 0; i < SIZE * SIZE; i++) {
      if (right[i] >= 3) for (let k = 0; k < right[i]; k++) add(i + k);
      if (down[i] >= 3) for (let k = 0; k < down[i]; k++) add(i + k * SIZE);
    }
    return found;
  }

  swap(a, b) {
    const ar = Math.floor(a / SIZE), ac = a % SIZE, br = Math.floor(b / SIZE), bc = b % SIZE;
    [this.board[ar][ac], this.board[br][bc]] = [this.board[br][bc], this.board[ar][ac]];
  }

  countBlue(cells) {
    return cells.filter(x => this.board[Math.floor(x / SIZE)][x % SIZE] === BLUE).length;
  }

  /** Legal swaps with their first-clear effects. Does not touch the RNG. */
  actions() {
    const out = [];
    for (let a = 0; a < SIZE * SIZE; a++) for (const b of [a % SIZE < SIZE - 1 ? a + 1 : -1, a < SIZE * (SIZE - 1) ? a + SIZE : -1]) {
      if (b < 0) continue;
      this.swap(a, b);
      const cells = this.matches();
      const target = this.countBlue(cells);
      this.swap(a, b);
      if (cells.length) out.push({id: `${a}-${b}`, a, b, target, total: cells.length});
    }
    return out;
  }

  get status() {
    if (this.collected >= this.goal) return 'won';
    if (this.moves <= 0) return 'lost';
    if (!this.actions().length) return 'dead';
    return 'playing';
  }

  greedy() {
    return this.actions().sort((a, b) => b.target - a.target || b.total - a.total || a.a - b.a)[0];
  }

  /** Remove cells, let survivors fall and refill from the top. Optionally records fall trajectories. */
  collapse(cells, falls = null) {
    const removed = new Set(cells);
    for (let c = 0; c < SIZE; c++) {
      const col = [], sources = [];
      for (let r = 0; r < SIZE; r++) if (!removed.has(r * SIZE + c)) { col.push(this.board[r][c]); sources.push(r); }
      const missing = SIZE - col.length;
      while (col.length < SIZE) col.unshift(Math.floor(this.random() * COLORS));
      const from = [...Array.from({length: missing}, (_, i) => i - missing), ...sources];
      for (let r = 0; r < SIZE; r++) {
        this.board[r][c] = col[r];
        if (falls) falls.push({to: r * SIZE + c, fromRow: from[r], isNew: r < missing});
      }
    }
  }

  /** Fast move for rollouts: assumes (a,b) is legal, no history or frames. Returns blue collected. */
  apply(a, b) {
    this.swap(a, b);
    this.moves--;
    let cells, gained = 0;
    while ((cells = this.matches()).length) {
      gained += this.countBlue(cells);
      this.collapse(cells);
    }
    this.collected += gained;
    return gained;
  }

  play(a, b) {
    if (this.status !== 'playing') return null;
    const action = this.actions().find(x => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    if (!action) return null;
    this.swap(a, b);
    this.moves--;
    const frames = [];
    let cells;
    while ((cells = this.matches()).length) {
      const target = this.countBlue(cells);
      this.collected += target;
      const frame = {board: structuredClone(this.board), cells, target, falls: []};
      frames.push(frame);
      this.collapse(cells, frame.falls);
      frame.after = structuredClone(this.board);
    }
    this.turns.push({a, b, frames, board: structuredClone(this.board), moves: this.moves, collected: this.collected});
    return frames;
  }

  trace() {
    return {version: 1, level: this.level, seed: this.seed, status: this.status, turns: this.turns};
  }
}
