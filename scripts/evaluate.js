import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Game,LEVELS} from '../public/src/engine.js';
import {observe,greedyChoice,PROMPT_VERSION} from '../public/src/agents.js';
import {chooseJev} from '../server/jev.js';
try{process.loadEnvFile('.env');}catch(e){if(e.code!=='ENOENT')throw e;}
const args=Object.fromEntries(process.argv.slice(2).map(a=>{const [k,...v]=a.replace(/^--/,'').split('=');return [k,v.length?v.join('='):true];}));
if(args.model)process.env.JEV_MODEL=String(args.model);
const agents=String(args.agents||'random,greedy').split(',');
const trials=Number(args.trials||20),mode=String(args.mode||'effects'),maxCalls=Number(args['max-calls']||0);
if(!agents.every(a=>['random','greedy','jev','mock'].includes(a))||!Number.isInteger(trials)||trials<1||trials>10000||!['raw','effects'].includes(mode))throw new Error('Invalid agents, trials or mode');
if(agents.includes('jev')&&(!args.live||!Number.isInteger(maxCalls)||maxCalls<1))throw new Error('Jev requires --live --max-calls=<explicit limit>');
const seeds=Array.from({length:trials},(_,i)=>1001+i),results=[];let liveCalls=0,liveStopped=false;
const output=resolve(String(args.out||`results/${Date.now()}`));await mkdir(output,{recursive:true});
await writeFile(resolve(output,'progress.jsonl'),'');
for(let level=0;level<LEVELS.length;level++)for(const agent of agents)for(const seed of seeds){
 if(agent==='jev'&&liveStopped)continue;
 const game=new Game(level);game.seed=seed;game.rng=seed; // Keep the fixture fixed; vary only refill draws.
 const initial=structuredClone(game.board),started=performance.now(),decisions=[];
 let policyRng=(seed^0xa5a5a5a5)>>>0,error=null;
 while(game.status==='playing'){
  const observation=observe(game,mode);let decision;
  try{
   if(agent==='jev'){
    if(observation.candidates.length>1&&liveCalls>=maxCalls)throw new Error('Live call budget exhausted');
    if(observation.candidates.length>1)liveCalls++;
    decision=await chooseJev(observation);
   }else if(agent==='random'){
    policyRng=(Math.imul(policyRng,1664525)+1013904223)>>>0;
    decision={action_id:observation.candidates[Math.floor(policyRng/4294967296*observation.candidates.length)].id};
   }else decision={action_id:greedyChoice(observation),provider:agent==='mock'?'mock':'greedy'};
   const action=game.actions().find(a=>a.id===decision.action_id);if(!action)throw new Error('Invalid policy action');
   decisions.push({turn:game.turns.length+1,...decision});game.play(action.a,action.b);
  }catch(e){error=e.message;if(agent==='jev')liveStopped=true;break;}
 }
 const result={level:level+1,level_version:1,agent,mode,seed,initial_board:initial,goal:LEVELS[level].goal,move_budget:LEVELS[level].moves,status:error?'infrastructure_failure':game.status,error,moves_used:LEVELS[level].moves-game.moves,collected:game.collected,remaining:Math.max(0,LEVELS[level].goal-game.collected),elapsed_ms:Math.round(performance.now()-started),input_tokens:decisions.reduce((s,d)=>s+(d.usage?.input_tokens||0),0),output_tokens:decisions.reduce((s,d)=>s+(d.usage?.output_tokens||0),0),decisions,trace:game.trace()};results.push(result);
 await writeFile(resolve(output,'progress.jsonl'),JSON.stringify(result)+'\n',{flag:'a'});
 console.log(`${agent} level=${level+1} seed=${seed} status=${result.status} blue=${game.collected}/${LEVELS[level].goal} moves=${result.moves_used} calls=${liveCalls}`);
 if(error&&agent==='jev')break; // Stop paid work after any provider or budget failure.
}
const summaries=[];
for(let level=1;level<=LEVELS.length;level++)for(const agent of agents){
 const group=results.filter(r=>r.level===level&&r.agent===agent),valid=group.filter(r=>r.status!=='infrastructure_failure'),wins=valid.filter(r=>r.status==='won'),n=valid.length,p=n?wins.length/n:null,z=1.96;
 let lo=null,hi=null;if(n){const center=(p+z*z/(2*n))/(1+z*z/n),margin=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/(1+z*z/n);lo=center-margin;hi=center+margin;}
 summaries.push({level,agent,mode,attempts:group.length,completed_episodes:n,infrastructure_failures:group.length-n,wins:wins.length,completion_rate:p,ci95_low:lo,ci95_high:hi,mean_moves_on_wins:wins.length?wins.reduce((s,r)=>s+r.moves_used,0)/wins.length:null,mean_remaining_on_losses:valid.length>wins.length?valid.filter(r=>r.status!=='won').reduce((s,r)=>s+r.remaining,0)/(valid.length-wins.length):null,dead_boards:valid.filter(r=>r.status==='dead').length,elapsed_ms:group.reduce((s,r)=>s+r.elapsed_ms,0),input_tokens:group.reduce((s,r)=>s+r.input_tokens,0),output_tokens:group.reduce((s,r)=>s+r.output_tokens,0)});
}
await writeFile(resolve(output,'runs.jsonl'),results.map(r=>JSON.stringify(r)).join('\n')+'\n');
const columns=Object.keys(summaries[0]);await writeFile(resolve(output,'summary.csv'),[columns.join(','),...summaries.map(r=>columns.map(k=>r[k]??'').join(','))].join('\n')+'\n');
await writeFile(resolve(output,'config.json'),JSON.stringify({rules_version:1,prompt_version:PROMPT_VERSION,agents,trials,mode,seeds,live_call_limit:maxCalls,live_calls_attempted:liveCalls,requested_model:process.env.JEV_MODEL||'jev-latest',interpretation:'Agent-based completion rates, not human difficulty. Shared refill seeds do not keep boards synchronized after different moves. No silent fallback.'},null,2));
console.table(summaries.map(({level,agent,completed_episodes,wins,completion_rate,infrastructure_failures})=>({level,agent,episodes:completed_episodes,wins,win_rate:completion_rate,failures:infrastructure_failures})));
console.log(`Saved: ${output}`);
