"""Exact Python mirror of public/src/engine.js and Gymnasium environment for MaskablePPO."""
from __future__ import annotations

import gymnasium as gym
from gymnasium import spaces
import numpy as np

SIZE = 7
COLORS = 5
BLUE = 0

LEVELS = [
    {"name": "İlk hasat", "goal": 24, "moves": 20, "seed": 491},
    {"name": "Mavi mevsim", "goal": 36, "moves": 22, "seed": 1247},
    {"name": "Sonbahar", "goal": 45, "moves": 23, "seed": 8712},
    {"name": "Çiy damlası", "goal": 20, "moves": 18, "seed": 3301},
    {"name": "Nehir kıyısı", "goal": 26, "moves": 26, "seed": 5519},
    {"name": "Göl başı", "goal": 30, "moves": 28, "seed": 7043},
    {"name": "Yağmur sonrası", "goal": 34, "moves": 27, "seed": 9157},
    {"name": "Mavi tarla", "goal": 28, "moves": 22, "seed": 11273},
    {"name": "Sis vadisi", "goal": 38, "moves": 33, "seed": 13469},
    {"name": "Gece yarısı", "goal": 32, "moves": 20, "seed": 15601},
    {"name": "Buzul", "goal": 42, "moves": 25, "seed": 17837},
    {"name": "Dolu fırtınası", "goal": 40, "moves": 30, "seed": 19991},
    {"name": "Derin su", "goal": 46, "moves": 28, "seed": 22123},
    {"name": "Okyanus", "goal": 50, "moves": 26, "seed": 24359},
    {"name": "Son hasat", "goal": 48, "moves": 28, "seed": 26591},
]

# Fixed row-major ordering of all 84 orthogonal swap pairs on a 7x7 grid.
CANONICAL_SWAPS: list[tuple[int, int]] = []
for _a in range(SIZE * SIZE):
    if _a % SIZE < SIZE - 1:
        CANONICAL_SWAPS.append((_a, _a + 1))
    if _a < SIZE * (SIZE - 1):
        CANONICAL_SWAPS.append((_a, _a + SIZE))

SWAP_TO_IDX: dict[tuple[int, int], int] = {pair: i for i, pair in enumerate(CANONICAL_SWAPS)}
NUM_ACTIONS = len(CANONICAL_SWAPS)  # 84


class Match3Game:
    """Bit-exact Python port of public/src/engine.js Game."""

    def __init__(self, level: int = 0, seed: int | None = None):
        spec = LEVELS[level]
        self.level = level
        self.seed = spec["seed"] if seed is None else seed
        self.rng = self.seed & 0xFFFFFFFF
        self.goal = spec["goal"]
        self.moves = spec["moves"]
        self.collected = 0
        self.board = [[0] * SIZE for _ in range(SIZE)]

        while True:
            for r in range(SIZE):
                for c in range(SIZE):
                    choices = [
                        x
                        for x in range(COLORS)
                        if not (c > 1 and self.board[r][c - 1] == x and self.board[r][c - 2] == x)
                        and not (r > 1 and self.board[r - 1][c] == x and self.board[r - 2][c] == x)
                    ]
                    self.board[r][c] = choices[int(self.random() * len(choices))]
            if self.actions():
                break

    def random(self) -> float:
        """Mulberry32 PRNG matching engine.js."""
        self.rng = (self.rng + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.rng
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t = (t ^ ((t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    def matches(self) -> list[int]:
        b = self.board
        right = [0] * (SIZE * SIZE)
        down = [0] * (SIZE * SIZE)
        for r in range(SIZE - 1, -1, -1):
            for c in range(SIZE - 1, -1, -1):
                i = r * SIZE + c
                right[i] = right[i + 1] + 1 if (c < SIZE - 1 and b[r][c + 1] == b[r][c]) else 1
                down[i] = down[i + SIZE] + 1 if (r < SIZE - 1 and b[r + 1][c] == b[r][c]) else 1

        seen = [False] * (SIZE * SIZE)
        found: list[int] = []
        for i in range(SIZE * SIZE):
            if right[i] >= 3:
                for k in range(right[i]):
                    cell = i + k
                    if not seen[cell]:
                        seen[cell] = True
                        found.append(cell)
            if down[i] >= 3:
                for k in range(down[i]):
                    cell = i + k * SIZE
                    if not seen[cell]:
                        seen[cell] = True
                        found.append(cell)
        return found

    def swap(self, a: int, b: int) -> None:
        ar, ac = divmod(a, SIZE)
        br, bc = divmod(b, SIZE)
        self.board[ar][ac], self.board[br][bc] = self.board[br][bc], self.board[ar][ac]

    def count_blue(self, cells: list[int]) -> int:
        b = self.board
        return sum(1 for x in cells if b[x // SIZE][x % SIZE] == BLUE)

    def actions(self) -> list[dict]:
        out: list[dict] = []
        for idx, (a, b) in enumerate(CANONICAL_SWAPS):
            self.swap(a, b)
            cells = self.matches()
            target = self.count_blue(cells)
            self.swap(a, b)
            if cells:
                out.append({"idx": idx, "id": f"{a}-{b}", "a": a, "b": b, "target": target, "total": len(cells)})
        return out

    def _has_match_around(self, r1: int, c1: int, r2: int, c2: int) -> bool:
        """Fast check: a swap of (r1,c1) and (r2,c2) can only create matches on their rows/cols."""
        b = self.board
        rows = (r1,) if r1 == r2 else (r1, r2)
        for r in rows:
            row = b[r]
            v = row[0]
            run = 1
            for c in range(1, SIZE):
                if row[c] == v:
                    run += 1
                    if run >= 3:
                        return True
                else:
                    v = row[c]
                    run = 1
        cols = (c1,) if c1 == c2 else (c1, c2)
        for c in cols:
            v = b[0][c]
            run = 1
            for r in range(1, SIZE):
                if b[r][c] == v:
                    run += 1
                    if run >= 3:
                        return True
                else:
                    v = b[r][c]
                    run = 1
        return False

    def has_any_action(self) -> bool:
        b = self.board
        for a, b_cell in CANONICAL_SWAPS:
            ar, ac = divmod(a, SIZE)
            br, bc = divmod(b_cell, SIZE)
            if b[ar][ac] == b[br][bc]:
                continue
            b[ar][ac], b[br][bc] = b[br][bc], b[ar][ac]
            ok = self._has_match_around(ar, ac, br, bc)
            b[ar][ac], b[br][bc] = b[br][bc], b[ar][ac]
            if ok:
                return True
        return False

    def action_mask(self) -> np.ndarray:
        mask = np.zeros(NUM_ACTIONS, dtype=bool)
        b = self.board
        for idx, (a, b_cell) in enumerate(CANONICAL_SWAPS):
            ar, ac = divmod(a, SIZE)
            br, bc = divmod(b_cell, SIZE)
            if b[ar][ac] == b[br][bc]:
                continue
            b[ar][ac], b[br][bc] = b[br][bc], b[ar][ac]
            if self._has_match_around(ar, ac, br, bc):
                mask[idx] = True
            b[ar][ac], b[br][bc] = b[br][bc], b[ar][ac]
        return mask

    @property
    def status(self) -> str:
        if self.collected >= self.goal:
            return "won"
        if self.moves <= 0:
            return "lost"
        if not self.has_any_action():
            return "dead"
        return "playing"

    def collapse(self, cells: list[int]) -> None:
        removed = set(cells)
        for c in range(SIZE):
            col = [self.board[r][c] for r in range(SIZE) if (r * SIZE + c) not in removed]
            while len(col) < SIZE:
                col.insert(0, int(self.random() * COLORS))
            for r in range(SIZE):
                self.board[r][c] = col[r]

    def apply(self, a: int, b: int) -> tuple[int, int]:
        """Execute a legal swap and return (blue_gained, total_cleared)."""
        self.swap(a, b)
        self.moves -= 1
        gained = 0
        total_cleared = 0
        while True:
            cells = self.matches()
            if not cells:
                break
            gained += self.count_blue(cells)
            total_cleared += len(cells)
            self.collapse(cells)
        self.collected += gained
        return gained, total_cleared


def encode_observation(board: list[list[int]], moves_remaining: int, blue_remaining: int) -> np.ndarray:
    """Encode raw state into (7, 7, 7) float32 tensor (channels-first):
    0..4: one-hot colors, 5: moves_remaining / 30, 6: blue_remaining / 50.
    """
    obs = np.zeros((7, SIZE, SIZE), dtype=np.float32)
    for r in range(SIZE):
        row = board[r]
        for c in range(SIZE):
            obs[row[c], r, c] = 1.0
    obs[5, :, :] = min(max(moves_remaining, 0), 40) / 30.0
    obs[6, :, :] = min(max(blue_remaining, 0), 80) / 50.0
    return obs


class Match3GymEnv(gym.Env):
    """Gymnasium environment for MaskablePPO training on randomized + benchmark Match-3 levels."""

    metadata = {"render_modes": []}

    def __init__(self, fixed_level: int | None = None):
        super().__init__()
        self.fixed_level = fixed_level
        self.observation_space = spaces.Box(low=0.0, high=2.0, shape=(7, SIZE, SIZE), dtype=np.float32)
        self.action_space = spaces.Discrete(NUM_ACTIONS)
        self.game: Match3Game | None = None
        self._np_rng = np.random.default_rng(42)

    def reset(self, *, seed: int | None = None, options: dict | None = None):
        super().reset(seed=seed)
        if seed is not None:
            self._np_rng = np.random.default_rng(seed)

        if self.fixed_level is not None:
            refill_seed = int(self._np_rng.integers(1, 2**31 - 1))
            self.game = Match3Game(level=self.fixed_level, seed=LEVELS[self.fixed_level]["seed"])
            self.game.rng = refill_seed & 0xFFFFFFFF
        else:
            # Domain randomization: mix random initial boards & varied budgets/goals with occasional curriculum levels
            p = float(self._np_rng.random())
            if p < 0.25:
                lvl = int(self._np_rng.integers(0, len(LEVELS)))
                self.game = Match3Game(level=lvl, seed=LEVELS[lvl]["seed"])
                self.game.rng = int(self._np_rng.integers(1, 2**31 - 1)) & 0xFFFFFFFF
            else:
                init_seed = int(self._np_rng.integers(1, 2**31 - 1))
                self.game = Match3Game(level=0, seed=init_seed)
                self.game.moves = int(self._np_rng.integers(14, 28))
                self.game.goal = int(self._np_rng.integers(18, 52))

        return self._get_obs(), {}

    def _get_obs(self) -> np.ndarray:
        assert self.game is not None
        return encode_observation(self.game.board, self.game.moves, max(0, self.game.goal - self.game.collected))

    def action_masks(self) -> np.ndarray:
        assert self.game is not None
        return self.game.action_mask()

    def step(self, action: int):
        assert self.game is not None
        a, b = CANONICAL_SWAPS[int(action)]
        gained, total_cleared = self.game.apply(a, b)

        # Shaped reward aligned with winning and finishing efficiently with remaining moves
        reward = (gained / max(1, self.game.goal)) * 1.0 + 0.005 * total_cleared
        status = self.game.status
        terminated = status != "playing"
        if status == "won":
            reward += 1.0 + 0.03 * self.game.moves
        elif status == "lost":
            rem = max(0, self.game.goal - self.game.collected)
            reward -= 0.4 * (rem / max(1, self.game.goal))
        elif status == "dead":
            reward -= 0.5

        info = {"status": status, "collected": self.game.collected, "goal": self.game.goal, "moves_left": self.game.moves}
        return self._get_obs(), float(reward), terminated, False, info
