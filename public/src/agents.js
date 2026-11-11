import {LEVELS} from './engine.js';
export const PROMPT_VERSION='match3-choice-v1';
export const TILE_NAMES=['blue','coral','yellow','green','purple'];
export function observe(game,mode='effects') {
 if(!['raw','effects'].includes(mode))throw new Error('Unknown observation mode');
 return {
  rules:'7x7 match-3. Coordinates are 1-based [row,column], top to bottom and left to right. Swap two orthogonally adjacent tiles. Horizontal/vertical runs of at least 3 clear simultaneously; intersections count once. Surviving tiles fall within their columns and empty top cells get independent uniform draws from five colors. Cascades repeat until stable. Each legal swap costs one move. All blue clears count. Win when the blue goal is met after the full cascade, including the last move. No legal swaps means the game ends. Future draws are unknown.',
  board:game.board.map(row=>row.map(v=>TILE_NAMES[v])),
  objective:{color:'blue',remaining:Math.max(0,LEVELS[game.level].goal-game.collected)},
  moves_remaining:game.moves,
  candidates:game.actions().map(a=>({id:a.id,swap:[[Math.floor(a.a/7)+1,a.a%7+1],[Math.floor(a.b/7)+1,a.b%7+1]],...(mode==='effects'?{immediate:{blue_cleared:a.target,total_cleared:a.total}}:{})})),
  observation_mode:mode
 };
}
export function greedyChoice(observation){
 // A raw-input heuristic computes its own first-clear counts, without any refill simulation.
 const scored=observation.candidates.map(c=>{
  if(c.immediate)return {id:c.id,...c.immediate};
  const b=observation.board.map(r=>r.slice());const [[r,c1],[s,d]]=c.swap.map(([r,c])=>[r-1,c-1]);
  [b[r][c1],b[s][d]]=[b[s][d],b[r][c1]];
  const cells=new Set();for(let y=0;y<7;y++)for(let x=0;x<7;x++)for(const [dy,dx] of [[1,0],[0,1]]){let run=[];for(let yy=y,xx=x;yy<7&&xx<7&&b[yy][xx]===b[y][x];yy+=dy,xx+=dx)run.push(yy*7+xx);if(run.length>=3)run.forEach(i=>cells.add(i));}
  return {id:c.id,blue_cleared:[...cells].filter(i=>b[Math.floor(i/7)][i%7]==='blue').length,total_cleared:cells.size};
 });
 return scored.sort((a,b)=>b.blue_cleared-a.blue_cleared||b.total_cleared-a.total_cleared)[0]?.id;
}
