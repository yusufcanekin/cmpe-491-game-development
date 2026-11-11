import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {Game,LEVELS} from '../public/src/engine.js';
import {observe} from '../public/src/agents.js';
import {chooseJev} from '../server/jev.js';
try{process.loadEnvFile('.env');}catch(e){if(e.code!=='ENOENT')throw e;}
const root=resolve('public'),port=Number(process.env.PORT||4911);
let inFlight=false,calls=0;
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(req.method==='POST'&&url.pathname==='/api/jev'){
  // Only the local game's same-origin UI can initiate billed requests.
  if(req.headers.origin!==`http://127.0.0.1:${port}`&&req.headers.origin!==`http://localhost:${port}`){send(res,403,{error:'Same-origin request required'});return;}
  if(inFlight){send(res,429,{error:'A Jev decision is already pending'});return;}
  if(calls>=120){send(res,429,{error:'120-call demo limit reached. Restart the server to reset.'});return;}
  inFlight=true;
  try{
   let body='';for await(const chunk of req){body+=chunk;if(body.length>8192)throw new Error('Request too large');}
   const input=JSON.parse(body);
   if(!Number.isInteger(input.level)||!LEVELS[input.level]||!Number.isInteger(input.moves)||input.moves<1||input.moves>LEVELS[input.level].moves||!Number.isInteger(input.collected)||input.collected<0||input.collected>=LEVELS[input.level].goal||!Array.isArray(input.board)||input.board.length!==7||!input.board.every(r=>Array.isArray(r)&&r.length===7&&r.every(v=>Number.isInteger(v)&&v>=0&&v<5))||!['raw','effects'].includes(input.mode))throw new Error('Invalid game state');
   const game=new Game(input.level);game.board=input.board;game.moves=input.moves;game.collected=input.collected;
   if(game.matches().length||game.status!=='playing')throw new Error('Board must be stable and playable');
   const observation=observe(game,input.mode);calls++;
   send(res,200,await chooseJev(observation));
  }catch(e){send(res,400,{error:e.message});}finally{inFlight=false;}
  return;
 }
 if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405).end();return;}
 try{
  const path=resolve(root,'.'+decodeURIComponent(url.pathname));
  if(path!==root&&!path.startsWith(root+'/')){res.writeHead(403).end();return;}
  const file=path===root?root+'/index.html':path;const content=await readFile(file);
  res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css'})[extname(file)]||'application/octet-stream');res.setHeader('Cache-Control','no-store');
  res.end(req.method==='HEAD'?undefined:content);
 }catch{res.writeHead(404).end('Not found');}
});
server.listen(port,'127.0.0.1',()=>console.log(`Mavi Hasat: http://127.0.0.1:${port} · Jev ${process.env.JEV_API_KEY?'configured':'not configured'}`));
