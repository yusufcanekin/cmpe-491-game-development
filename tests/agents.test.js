import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../public/src/engine.js';
import {observe,greedyChoice} from '../public/src/agents.js';
import {buildRequest,chooseJev} from '../server/jev.js';
test('observations omit seeds and future draws; effects do not change live RNG',()=>{
 const game=new Game(),before=JSON.stringify(game),raw=observe(game,'raw'),effects=observe(game,'effects');
 assert.equal(JSON.stringify(game),before);assert.ok(!('seed' in raw));assert.ok(raw.candidates.every(c=>!('immediate'in c)));assert.ok(effects.candidates.every(c=>c.immediate));
 assert.equal(greedyChoice(raw),game.greedy().id);assert.equal(greedyChoice(effects),game.greedy().id);
});
test('official choice schema maps every legal action; mock transport validates returned ID',async()=>{
 const observation=observe(new Game(),'raw'),id=observation.candidates[0].id,request=buildRequest(observation,'test-model');
 assert.deepEqual(Object.keys(request.questions.move.criteria),observation.candidates.map(c=>c.id));
 const decision=await chooseJev(observation,{key:'test-only',fetchImpl:async(url,options)=>{
  assert.equal(url,'https://api.typesafe.ai/v1/systemone');assert.equal(options.redirect,'error');
  return {ok:true,json:async()=>({model:'mock-v1',answers:{move:{choice:id}},usage:{input_tokens:10}})};
 }});
 assert.equal(decision.action_id,id);assert.equal(decision.resolved_model,'mock-v1');
 await assert.rejects(chooseJev(observation,{key:'test-only',fetchImpl:async()=>({ok:true,json:async()=>({answers:{move:{choice:'illegal'}}})})}),/unknown action/);
 await assert.rejects(chooseJev(observation,{key:'test-only',fetchImpl:async()=>({ok:false,status:429})}),/HTTP 429/);
});
test('fall trajectories preserve surviving tiles and identify new draws',()=>{
 const game=new Game(),a=game.greedy(),frames=game.play(a.a,a.b);
 for(const frame of frames){
  assert.equal(frame.falls.length,49);
  for(const fall of frame.falls){const row=Math.floor(fall.to/7),c=fall.to%7;
   assert.ok(fall.fromRow<=row);
   if(!fall.isNew){assert.equal(frame.board[fall.fromRow][c],frame.after[row][c]);assert.ok(!frame.cells.includes(fall.fromRow*7+c));}
   else assert.ok(fall.fromRow<0);
  }
 }
});
