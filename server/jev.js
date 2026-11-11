import {PROMPT_VERSION} from '../public/src/agents.js';
export function buildRequest(observation,model='jev-latest'){
 const {candidates,...state}=observation;
 return {model,state,questions:{move:{type:'choice',instructions:'Select one legal swap to maximize the chance of collecting the remaining blue tiles before moves run out. Consider the current board, objective and remaining moves. Future refills are unknown; immediate effects, if supplied, cover only the first simultaneous clear. Choose exactly one supplied action ID.',criteria:Object.fromEntries(candidates.map(c=>[c.id,JSON.stringify({swap:c.swap,...(c.immediate?{immediate:c.immediate}:{})})]))}}};
}
export async function chooseJev(observation,{key=process.env.JEV_API_KEY,model=process.env.JEV_MODEL||'jev-latest',fetchImpl=fetch}={}){
 if(!key)throw new Error('JEV_API_KEY is missing in .env');
 if(!observation.candidates.length)throw new Error('No legal actions');
 if(observation.candidates.length===1)return {action_id:observation.candidates[0].id,provider:'forced',latency_ms:0,usage:{input_tokens:0,output_tokens:0},prompt_version:PROMPT_VERSION};
 const started=performance.now();
 let res;try{res=await fetchImpl('https://api.typesafe.ai/v1/systemone',{method:'POST',headers:{'Authorization':`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(buildRequest(observation,model)),signal:AbortSignal.timeout(20000),redirect:'error'});}catch{throw new Error('Jev connection failed or timed out; no fallback move was played.');}
 if(!res.ok)throw new Error(`Jev HTTP ${res.status}; no fallback move was played.`);
 let data;try{data=await res.json();}catch{throw new Error('Jev returned invalid JSON');}
 const answer=data.answers?.move;
 if(!observation.candidates.some(c=>c.id===answer?.choice))throw new Error('Jev returned an unknown action ID');
 return {action_id:answer.choice,provider:'jev',requested_model:model,resolved_model:data.model??null,probabilities:answer.probabilities??null,confidence:answer.confidence??null,latency_ms:Math.round(performance.now()-started),usage:data.usage??{},prompt_version:PROMPT_VERSION};
}
