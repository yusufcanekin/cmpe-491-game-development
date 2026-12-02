import {test} from 'node:test';import assert from 'node:assert/strict';
import {Game,LEVELS} from '../public/src/engine.js';import {buildSession} from '../public/src/telemetry.js';

const ids={sessionId:'00000000-0000-4000-8000-000000000001',playerId:'00000000-0000-4000-8000-000000000002'};

test('finished game row: 1-based level, actors per turn, swaps replay to the same result',()=>{
 const g=new Game(2);const decisions=[];
 while(g.status==='playing'){const a=g.greedy();if(g.turns.length%2)decisions.push({turn:g.turns.length,actor:'greedy'});g.play(a.a,a.b);}
 const row=buildSession({game:g,decisions,hints:3,startedAt:1000,now:4500,...ids});
 assert.equal(row.level,3);assert.equal(row.seed,LEVELS[2].seed);assert.equal(row.status,g.status);
 assert.equal(row.moves_used,g.turns.length);assert.equal(row.move_budget,LEVELS[2].moves);
 assert.equal(row.agent_moves,decisions.length);assert.equal(row.human_moves+row.agent_moves,row.moves_used);
 assert.equal(row.hints,3);assert.equal(row.duration_ms,3500);
 const r=new Game(row.level-1,row.seed);for(const [a,b,actor,collected] of row.turns){assert.ok(['human','greedy'].includes(actor));r.play(a,b);assert.equal(r.collected,collected);}
 assert.equal(r.status,row.status);assert.equal(r.collected,row.collected);
 assert.ok(JSON.stringify(row.turns).length<32768);
});

test('abandoned game is marked and duration is clamped',()=>{
 const g=new Game(0);const a=g.greedy();g.play(a.a,a.b);
 const row=buildSession({game:g,decisions:[],hints:0,startedAt:5000,now:1000,abandoned:true,...ids});
 assert.equal(row.status,'abandoned');assert.equal(row.duration_ms,0);assert.deepEqual(row.turns[0].slice(0,3),[a.a,a.b,'human']);
});
