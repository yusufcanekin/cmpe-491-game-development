import {Game,LEVELS} from './engine.js';
const $=s=>document.querySelector(s), colors=['blue','coral','yellow','green','purple'],names=['mavi damla','mercan daire','sarı elmas','yeşil yaprak','mor kristal'];
let game,selected=null,busy=false,token=0,auto=false;
let decisions=[];
LEVELS.forEach((l,i)=>{let b=document.createElement('button');b.textContent=`0${i+1} · ${['Başlangıç','Orta','Zor'][i]}`;b.onclick=()=>start(i);$('#levels').append(b);});
function start(level=game?.level??0){auto=false;decisions=[];$('#jev-info').textContent='Her karar API kullanır · oyun başına en fazla kalan hamle sayısı';$('#jev-auto').textContent='Jev oynasın ▷';token++;busy=false;selected=null;game=new Game(level);$('#message').textContent='İlk hamle senin.';$('#combo').textContent='';$('#seed').textContent=`SABİT TAHTA / ${game.seed}`;[...$('#levels').children].forEach((b,i)=>b.classList.toggle('active',i===level));render();}
function render(board=game.board,clearing=[]){$('#board').replaceChildren();board.forEach((row,r)=>row.forEach((v,c)=>{let id=r*7+c,b=document.createElement('button');b.className=`tile${selected===id?' selected':''}${clearing.includes(id)?' clearing':''}`;b.setAttribute('aria-label',`${r+1}. satır ${c+1}. sütun: ${names[v]}`);b.setAttribute('aria-pressed',selected===id);b.disabled=busy||game.status!=='playing';let g=document.createElement('span');g.className=`gem ${colors[v]}`;b.append(g);b.onclick=()=>choose(id);$('#board').append(b);}));$('#progress').textContent=game.collected;$('#goal').textContent=`/ ${LEVELS[game.level].goal}`;$('#moves').textContent=game.moves;$('#bar').style.width=`${Math.min(100,game.collected/LEVELS[game.level].goal*100)}%`;for(let id of ['hint','agent','jev-step'])$('#'+id).disabled=busy||game.status!=='playing';$('#jev-mode').disabled=busy||auto;$('#result').hidden=busy||game.status==='playing';if(!busy&&game.status!=='playing'){const won=game.status==='won';$('#result-icon').textContent=won?'✳':'◌';$('#result-title').textContent=won?'Güzel bir hasat!':game.status==='dead'?'Tahta dinleniyor.':'Bir hamle daha…';$('#result-text').textContent=won?`${game.collected} mavi taş, ${game.moves} kalan hamle. Bir sonraki bahçe seni bekliyor.`:game.status==='dead'?'Yasal eşleşme kalmadı. Aynı tahtada yeni bir yol deneyebilirsin.':`${game.collected} / ${LEVELS[game.level].goal} mavi topladın. Aynı tahtada farklı bir yol dene.`;}}
function choose(id){if(busy)return;if(selected===null){selected=id;render();return;}if(selected===id){selected=null;render();return;}let a=selected;if(Math.abs(Math.floor(a/7)-Math.floor(id/7))+Math.abs(a%7-id%7)!==1){selected=id;render();return;}move(a,id);}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function animateFalls(frame){
 render(frame.after);
 const board=$('#board'),tiles=[...board.children];
 const bounds=board.getBoundingClientRect();
 const overlay=document.createElement('div');overlay.className='motion-layer';
 board.append(overlay);
 const animations=[];
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 for(const fall of frame.falls){
  const tile=tiles[fall.to],row=Math.floor(fall.to/7),distance=row-fall.fromRow;
  if(!distance)continue;
  const rect=tile.getBoundingClientRect();
  const piece=document.createElement('span');piece.className='moving-tile';
  Object.assign(piece.style,{left:`${rect.left-bounds.left-board.clientLeft}px`,top:`${rect.top-bounds.top-board.clientTop}px`,width:`${rect.width}px`,height:`${rect.height}px`});
  piece.append(tile.firstChild.cloneNode(true));tile.firstChild.style.visibility='hidden';overlay.append(piece);
  const step=rect.height+5;
  animations.push(piece.animate([{transform:`translateY(${-distance*step}px)`},{transform:'translateY(0)'}],{duration:reduced?0:180+distance*22,easing:'cubic-bezier(.35,0,.65,1)',fill:'both'}).finished);
 }
 await Promise.all(animations);
 if(overlay.isConnected){tiles.forEach(tile=>{if(tile.firstChild)tile.firstChild.style.visibility='';});overlay.remove();}
}
async function animateClear(cells){
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 await Promise.all(cells.map(id=>{
  const tile=$('#board').children[id];
  return tile.animate([{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.15)'}],{duration:reduced?0:150,fill:'forwards',easing:'ease-in'}).finished;
 }));
}
async function move(a,b){const frames=game.play(a,b);selected=null;if(!frames){$('#message').textContent='Bu takas eşleşme oluşturmuyor. Başka bir çift dene.';render();return;}busy=true;let current=token;for(let frame of frames){if(current!==token)return;render(frame.board);await wait(90);if(current!==token)return;await animateClear(frame.cells);if(current!==token)return;await animateFalls(frame);await wait(50);}if(current!==token)return;busy=false;const total=frames.reduce((n,f)=>n+f.target,0);$('#message').textContent=total?`+${total} mavi toplandı. Güzel hamle.`:'Tahta değişti. Yeni fırsatlara bak.';$('#combo').textContent=frames.length>1?`${frames.length}× ZİNCİR`:'';render();}
$('#hint').onclick=()=>{let a=game.greedy();if(!a)return;selected=null;render();for(let id of [a.a,a.b])$('#board').children[id].classList.add('hint');$('#message').textContent='İşaretli iki taşı değiştirmeyi dene.';};
$('#agent').onclick=()=>{let a=game.greedy();if(a)move(a.a,a.b);};$('#reset').onclick=()=>start();$('#again').onclick=()=>start();$('#download').onclick=()=>{let url=URL.createObjectURL(new Blob([JSON.stringify({...game.trace(),decisions},null,2)],{type:'application/json'}));let a=document.createElement('a');a.href=url;a.download=`mavi-hasat-${game.seed}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};

async function jevStep(){
 if(busy||game.status!=='playing')return;
 const current=token;busy=true;selected=null;render();
 $('#message').textContent='Jev hamle seçiyor…';
 try{
  const mode=$('#jev-mode').value;
  const response=await fetch('/api/jev',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({board:game.board,level:game.level,moves:game.moves,collected:game.collected,mode})});
  const decision=await response.json();
  if(current!==token)return;
  if(!response.ok)throw new Error(decision.error||'Jev isteği başarısız');
  const action=game.actions().find(a=>a.id===decision.action_id);
  if(!action)throw new Error('Jev geçersiz hamle döndürdü');
  decisions.push({turn:game.turns.length+1,observation_mode:mode,...decision});
  busy=false;
  $('#jev-info').textContent=`${decision.resolved_model||'Tek yasal hamle'} · ${decision.latency_ms} ms · ${decision.usage?.input_tokens??0} giriş token`;
  await move(action.a,action.b);
 }catch(e){if(current!==token)return;auto=false;busy=false;render();$('#message').textContent=e.message;}
}
$('#jev-step').onclick=()=>jevStep();
$('#jev-auto').onclick=async()=>{
 if(auto){auto=false;$('#jev-auto').textContent='Jev oynasın ▷';return;}
 if(busy||game.status!=='playing')return;
 auto=true;$('#jev-auto').textContent='Durdur ■';const current=token;
 while(auto&&current===token&&game.status==='playing'){await jevStep();}
 if(current===token){auto=false;$('#jev-auto').textContent='Jev oynasın ▷';$('#jev-mode').disabled=busy;}
};

start();
