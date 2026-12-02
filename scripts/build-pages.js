// Export only public assets and benchmark files explicitly tracked by Git.
import {cp, mkdir, readFile, writeFile, rm} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import {execFileSync} from 'node:child_process';
import {resolve, join} from 'node:path';

const dist=resolve('dist');
await rm(dist,{recursive:true,force:true});
await cp('public',dist,{recursive:true});
await writeFile(join(dist,'runtime-config.json'),JSON.stringify({static:true}));
await writeFile(join(dist,'.nojekyll'),'');
const tracked=execFileSync('git',['ls-files','-z','results']).toString().split('\0').filter(Boolean);
const summaries=tracked.filter(p=>/^results\/[\w.-]+\/summary\.csv$/.test(p)).sort();
const runs=[];
const fields=['level','agent','mode','seed','status','goal','collected','moves_used','move_budget'];
for(const file of summaries){
 const id=file.split('/')[1];
 const [header,...rows]=(await readFile(file,'utf8')).trim().split('\n').map(l=>l.trim().split(','));
 const summary=rows.map(cells=>Object.fromEntries(header.map((k,i)=>[k,cells[i]===''?null:Number.isNaN(Number(cells[i]))?cells[i]:Number(cells[i])])));
 const configPath=`results/${id}/config.json`;
 const config=tracked.includes(configPath)?JSON.parse(await readFile(configPath,'utf8')):{};
 const tracePath=`results/${id}/runs.jsonl`,hasReplays=tracked.includes(tracePath);
 runs.push({id,config,summary,hasReplays});
 if(!hasReplays)continue;
 const directory=join(dist,'data','replays',id);await mkdir(directory,{recursive:true});
 const index=[];
 for await(const line of createInterface({input:createReadStream(tracePath),crlfDelay:Infinity})){
  if(!line.trim())continue;
  const episode=JSON.parse(line);
  if(!Array.isArray(episode.initial_board)||!Array.isArray(episode.trace?.turns))continue;
  if(!Number.isInteger(episode.level)||!Number.isInteger(episode.seed)||!/^\w+$/.test(episode.agent))throw new Error('Unsafe replay identifier');
  await writeFile(join(directory,`${episode.level}-${episode.agent}-${episode.seed}.json`),JSON.stringify(episode));
  index.push(Object.fromEntries(fields.map(k=>[k,episode[k]])));
 }
 await writeFile(join(directory,'index.json'),JSON.stringify(index));
}
await mkdir(join(dist,'data'),{recursive:true});
await writeFile(join(dist,'data','results.json'),JSON.stringify(runs));
console.log(`Pages export: ${runs.length} benchmark summaries, ${runs.filter(r=>r.hasReplays).length} replay collections → dist/`);
