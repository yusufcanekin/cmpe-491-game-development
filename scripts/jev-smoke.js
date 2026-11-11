import {Game} from '../public/src/engine.js';
import {observe} from '../public/src/agents.js';
import {chooseJev} from '../server/jev.js';
process.loadEnvFile('.env');
const g=new Game();const observation=observe(g,'raw');const decision=await chooseJev(observation);
const action=g.actions().find(a=>a.id===decision.action_id);g.play(action.a,action.b);
// Deliberately print only game/usage metadata, never keys or headers.
console.log(JSON.stringify({...decision,candidate_count:observation.candidates.length,blue_collected:g.collected,moves_remaining:g.moves},null,2));
