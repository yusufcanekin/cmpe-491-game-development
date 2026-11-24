"""Verify bit-exact parity between public/src/engine.js and python/match3_env.py."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from match3_env import LEVELS, Match3Game

ROOT = Path(__file__).resolve().parent.parent

NODE_SCRIPT = r"""
import {Game, LEVELS} from './public/src/engine.js';
import {greedyChoice, observe} from './public/src/agents.js';

const out = [];
for (let level = 0; level < LEVELS.length; level++) {
  for (const seed of [1001, 1002, 1003]) {
    const g = new Game(level);
    g.seed = seed;
    g.rng = seed;
    const steps = [{board: structuredClone(g.board), moves: g.moves, collected: g.collected, actions: g.actions().map(a => a.id)}];
    while (g.status === 'playing') {
      const id = greedyChoice(observe(g, 'raw'));
      const act = g.actions().find(a => a.id === id);
      g.play(act.a, act.b);
      steps.push({action: id, board: structuredClone(g.board), moves: g.moves, collected: g.collected, status: g.status, actions: g.actions().map(a => a.id)});
    }
    out.push({level, seed, steps});
  }
}
console.log(JSON.stringify(out));
"""


def main() -> None:
    raw = subprocess.check_output(["node", "--input-type=module", "-e", NODE_SCRIPT], cwd=ROOT, text=True)
    cases = json.loads(raw)

    total_steps = 0
    for case in cases:
        level, seed = case["level"], case["seed"]
        py = Match3Game(level=level)
        py.seed = seed
        py.rng = seed

        init_js = case["steps"][0]
        assert py.board == init_js["board"], f"Initial board mismatch on level {level}"
        assert [a["id"] for a in py.actions()] == init_js["actions"], f"Initial actions mismatch on level {level}"

        for js_step in case["steps"][1:]:
            a_str, b_str = js_step["action"].split("-")
            py.apply(int(a_str), int(b_str))
            assert py.board == js_step["board"], f"Board mismatch level={level} seed={seed} action={js_step['action']}"
            assert py.moves == js_step["moves"], "Moves mismatch"
            assert py.collected == js_step["collected"], "Collected mismatch"
            assert py.status == js_step["status"], "Status mismatch"
            assert [a["id"] for a in py.actions()] == js_step["actions"], "Actions mismatch"
            mask_indices = [i for i, v in enumerate(py.action_mask()) if v]
            assert mask_indices == [a["idx"] for a in py.actions()], "Mask mismatch"
            total_steps += 1

    print(f"Parity OK across {len(cases)} episodes and {total_steps} greedy turns.")


if __name__ == "__main__":
    main()
