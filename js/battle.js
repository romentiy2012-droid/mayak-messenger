import {$,post,state,prefs,element as el,button,avatar,toast,problem} from './core.js';
import {FLEET,LETTERS,coordinate,shipAt,canPlace,randomFleet,remaining,moveAim} from './battle-model.js';
import {battleSound,battleSoundEnabled,toggleBattleSound,unlockBattleSound,stopBattleSound} from './battle-audio.js';
import {COMPUTER,isComputerGame,createComputerGame,validComputerGame,computerView,computerAction} from './battle-bot.js';
import {fleetIcons,addShipSilhouettes,shipSVG} from './battle-art.js';

let root,active=false,owner=null,lobby={games:[],live:[],ranking:[]},game=null,gameId=null;
let epoch=0,loading=false,busy=false,animating=false,timer,previousFocus,previousScroll=0,own=false,aim=64;
let fleet=[],selected=0,vertical=false,lastSnapshot='',lastLobby='',retryShot=null,reactionAt=0;
let stickTimer,stickPointer=null,stickStep=[0,0],animation,animationTimer,finishImpact;
let computerTimer,computerCache=null,computerUnsaved=false;
const computerKey=()=>`battle.computer:${location.pathname}:${state.user?.id}`;
function savedComputer(){
 if(computerCache?.a===state.user?.id)return computerCache;
 try{const g=JSON.parse(prefs.get(computerKey(),'null'));if(validComputerGame(g,state.user?.id))return computerCache=g;}catch{}
 return null;
}
function saveComputer(g){computerCache=g;computerUnsaved=!prefs.set(computerKey(),JSON.stringify(g));}
async function rpc(action,id=null,data={}){
 if(isComputerGame(id)){
  const g=savedComputer();if(!g||g.id!==id)throw Object.assign(Error('Партия с компьютером не найдена на этом устройстве.'),{status:404});
  const view=computerAction(g,action,data);if(action!=='get')saveComputer(g);return view;
 }
 return post('battle',{action,id,data,_user:state.user?.id});
}
function startComputer(){
 const saved=savedComputer(),g=saved&&['setup','active'].includes(saved.status)?saved:createComputerGame(state.user);
 saveComputer(g);setGame(g.id);
}
const myReady=()=>game&&(state.user.id===game.a?game.ready_a:game.ready_b);
const peerName=g=>g.a===state.user?.id?g.name_b:g.name_a;
const draftKey=()=>`battle.draft:${location.pathname}:${owner}:${gameId}`;
function message(text){$('battle-error').textContent=text;$('battle-error').hidden=!text;}
function make(){
 root=el('section','battle-screen');root.id='battle-screen';root.hidden=true;root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-labelledby','battle-title');
 root.innerHTML=`<div class="battle-shell"><header class="battle-header"><button id="battle-back" type="button" aria-label="Назад в чат">‹</button><div><span class="battle-brand">⚓ МАЯК</span><h1 id="battle-title">Морской бой</h1></div><button id="battle-sound" type="button"></button></header><p id="battle-error" class="battle-error" role="alert" hidden></p><main id="battle-content"></main></div>`;
 document.body.append(root);$('battle-back').onclick=()=>closeBattle();$('battle-sound').onclick=()=>{toggleBattleSound();soundLabel();};soundLabel();
 root.addEventListener('pointerdown',unlockBattleSound,{passive:true});
 root.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();closeBattle();return;}
  if(e.key==='Tab'){const all=[...root.querySelectorAll('button:not(:disabled),[tabindex="0"]')].filter(n=>n.getClientRects().length);if(!all.length)return;const first=all[0],last=all.at(-1);if(e.shiftKey&&document.activeElement===first){last.focus();e.preventDefault();}else if(!e.shiftKey&&document.activeElement===last){first.focus();e.preventDefault();}}
 });
}
function soundLabel(){const b=$('battle-sound');if(b){b.textContent=battleSoundEnabled()?'♪':'♪̸';b.setAttribute('aria-label',battleSoundEnabled()?'Выключить звук боя':'Включить звук боя');b.setAttribute('aria-pressed',String(battleSoundEnabled()));}}
function saveFleet(){prefs.set(draftKey(),JSON.stringify({fleet,vertical}));}
function restoreFleet(){
 fleet=[];selected=0;vertical=false;
 try{const d=JSON.parse(prefs.get(draftKey(),'null'));if(d&&Array.isArray(d.fleet)&&d.fleet.length<=10&&d.fleet.every((s,i)=>s===null||Array.isArray(s)&&s.length===FLEET[i]&&s.every(c=>Number.isInteger(c)&&c>=0&&c<100)&&canPlace(d.fleet.slice(0,i).filter(Boolean),s))){fleet=d.fleet;vertical=!!d.vertical;}}catch{}
 selected=Math.max(0,FLEET.findIndex((_,i)=>!fleet[i]));
}
function stopStick(){clearTimeout(stickTimer);stickPointer=null;stickStep=[0,0];const cap=root?.querySelector('.battle-stick-cap');if(cap)cap.style.transform='translate(-50%,-50%)';}
function stopEffects(){clearTimeout(computerTimer);computerTimer=null;stopStick();animation?.cancel();animation=null;clearTimeout(animationTimer);finishImpact?.();finishImpact=null;root?.querySelector('.battle-torpedo')?.remove();root?.querySelectorAll('.battle-impact').forEach(n=>n.remove());animating=false;stopBattleSound();}
export function openBattle(id=null,push=true){
 if(!state.user)return;if(!root)make();
 if(!active){previousFocus=document.activeElement;previousScroll=$('messages-scroll').scrollTop;document.dispatchEvent(new Event('mayak-expression-close'));document.activeElement?.blur();active=true;root.hidden=false;$('chat').inert=true;document.body.dataset.battleOpen='true';if(push)history.pushState({...history.state,mayakBattle:true},'',location.pathname+location.search+'#battle');$('battle-back').focus({preventScroll:true});}
 if(owner!==state.user.id){owner=state.user.id;lobby={games:[],live:[],ranking:[]};game=null;gameId=null;}
 setGame(id);poll(true);
}
function setGame(id){
 stopEffects();++epoch;gameId=id;game=null;own=false;retryShot=null;aim=64;lastSnapshot='';message('');
 if(isComputerGame(id)){const saved=savedComputer();if(saved?.id===id)game=computerView(saved);}
 if(id)restoreFleet();render();
}
export function closeBattle(back=true){
 if(!active)return;active=false;++epoch;stopEffects();root.hidden=true;$('chat').inert=false;delete document.body.dataset.battleOpen;
 $('messages-scroll').scrollTop=previousScroll;if(state.user&&previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
 if(back&&history.state?.mayakBattle)history.back();
}
function summary(g){if(g.status==='invited')return g.inviter===state.user.id?'Вызов отправлен':'Тебя вызывают';if(g.status==='setup')return 'Расстановка кораблей';if(g.status==='active')return g.turn===state.user.id?'Твой ход':'Ход соперника';return g.winner===state.user.id?'Победа':'Поражение';}
function renderPins(){
 const bar=$('battle-pins'),incoming=lobby.games.filter(g=>g.status==='invited'&&g.inviter!==state.user?.id),turns=lobby.games.filter(g=>g.status==='active'&&g.turn===state.user?.id);
 bar.replaceChildren();
 for(const g of incoming.slice(0,2)){const row=el('div','battle-pin-row');row.append(el('span','',`⚓ ${peerName(g)} вызывает тебя на морской бой`),button('Ответить',()=>openBattle(g.id),'battle-pin-action'));bar.append(row);}
 for(const g of lobby.live.slice(0,3)){const row=el('div','battle-pin-row');row.append(el('span','',`⚓ ${g.name_a} и ${g.name_b} сейчас сражаются в морском бою`));bar.append(row);}
 if(lobby.live.length>3)bar.append(button(`Ещё боёв: ${lobby.live.length-3}`,()=>openBattle(),'battle-pin-action'));
 bar.hidden=!bar.childElementCount;
 const count=incoming.length+turns.length,badge=$('battle-badge');badge.textContent=count?String(count):'';badge.hidden=!count;
}
function section(title){const s=el('section','battle-card');s.append(el('h2','',title));return s;}
function action(label,fn,cls=''){const b=button(label,()=>perform(fn),'battle-button '+cls);b.disabled=busy;return b;}
function lobbyUI(content){
 const solo=section('Сыграть одному'),saved=savedComputer(),resume=saved&&['setup','active'].includes(saved.status);
 solo.classList.add('battle-computer-card');solo.append(el('p','battle-muted',resume?'Твоя партия с компьютером сохранена на этом устройстве.':'Компьютер готов к бою — товарища ждать не нужно.'),button(resume?'Продолжить с компьютером':'Играть с компьютером',startComputer,'battle-button battle-accent'),el('small','battle-muted','Одиночная игра · без рейтинга компании'));content.append(solo);
 const games=section('Активные партии'),open=lobby.games.filter(g=>g.status!=='finished').sort((a,b)=>Number(b.turn===state.user.id)-Number(a.turn===state.user.id));
 if(!open.length)games.append(el('p','battle-muted','Пока тихо. Вызови товарища на первый бой.'));
 for(const g of open){const row=el('div','battle-game-row'),info=el('div');info.append(el('strong','',`Бой с ${peerName(g)}`),el('small',g.turn===state.user.id?'battle-your-turn':'',summary(g)));row.append(info,button(g.status==='invited'&&g.inviter!==state.user.id?'Ответить':'Открыть',()=>openBattle(g.id),'battle-button'));games.append(row);}content.append(games);
 const people=section('Вызвать товарища');
 for(const p of state.people.filter(p=>p.id!==state.user.id)){const row=el('div','battle-person'),info=el('div','battle-person-info');const presence=el('small',p.online?'battle-online':'battle-muted',p.online?'● В сети':'○ Не в сети');info.append(el('strong','',p.name),presence);const existing=open.find(g=>g.a===p.id||g.b===p.id);row.append(avatar(p),info,existing?button('К партии',()=>openBattle(existing.id),'battle-button'):action('Вызвать',async()=>{const g=await rpc('invite',null,{peer:p.id});if(active)setGame(g.id);},'battle-accent'));people.append(row);}
 if(!people.querySelector('.battle-person'))people.append(el('p','battle-muted','Товарищи появятся здесь после загрузки списка участников.'));content.append(people);
 const rank=section('Рейтинг компании');if(!lobby.ranking.length)rank.append(el('p','battle-muted','Победы и поражения появятся после первого завершённого боя.'));
 else{const table=el('table');const head=el('tr');for(const t of ['Игрок','Победы','Поражения'])head.append(el('th','',t));table.append(head);for(const p of lobby.ranking){const row=el('tr');for(const v of [p.name,p.wins,p.losses])row.append(el('td','',String(v)));table.append(row);}rank.append(table);}content.append(rank);
 const finished=lobby.games.filter(g=>g.status==='finished').slice(0,5);if(finished.length){const past=section('Последние бои');for(const g of finished)past.append(button(`${peerName(g)} · ${summary(g)}`,()=>openBattle(g.id),'battle-history'));content.append(past);}
 content.append(el('p','battle-note','Классический флот: 4 · 3 · 3 · 2 · 2 · 2 · 1 · 1 · 1 · 1. Попадание даёт ещё один выстрел. Партию можно продолжить позже.'));
}
function render(){
 if(!active)return;stopStick();const content=$('battle-content'),focused=document.activeElement?.id;content.replaceChildren();
 if(!gameId){lobbyUI(content);return;}
 content.append(button('‹ Все партии',()=>{setGame(null);poll(true);},'battle-lobby-link'));
 if(!game){content.append(el('p','battle-muted','Загружаем партию…'));return;}
 if(game.status==='invited'){
  const card=section(game.inviter===state.user.id?'Вызов отправлен':`${peerName(game)} вызывает тебя`);card.append(el('p','battle-muted',game.inviter===state.user.id?`Ждём ответа: ${peerName(game)}. Можно вернуться в чат.`:'Принять вызов на морской бой?'));
  if(game.inviter!==state.user.id)card.append(action('Принять',()=>update('accept'),'battle-accent'),action('Отклонить',()=>update('decline')));else card.append(action('Отменить вызов',()=>update('cancel')));content.append(card);return;
 }
 if(['declined','cancelled'].includes(game.status)){content.append(el('p','battle-muted',game.status==='declined'?'Вызов отклонён.':'Партия отменена.'));return;}
 const setup=game.status==='setup',ready=myReady();
 if(isComputerGame(gameId))content.append(el('p','battle-solo-note',computerUnsaved?'Игра с компьютером · хранилище недоступно, партия сохранится только до закрытия страницы.':'Игра с компьютером · партия сохраняется на этом устройстве'));
 const bar=el('div','battle-playerbar'),me=el('div'),enemy=el('div');me.append(el('strong','',state.user.name));enemy.append(el('strong','',peerName(game)));
 const shots=game.shots||[],mine=shots.filter(s=>s.actor===state.user.id),theirs=shots.filter(s=>s.actor!==state.user.id);
 if(!setup){me.append(fleetIcons(remaining(game.fleet||[],theirs)));enemy.append(fleetIcons(game.enemy_remaining||[]));}
 bar.append(me,el('strong','battle-turn',setup?'Расстановка':game.status==='finished'?(game.winner===state.user.id?'Победа!':'Поражение'):game.turn===state.user.id?'Твой ход':'Ход соперника'),enemy);content.append(bar);
 if(setup){
  content.append(el('p','battle-hint',ready?'Флот готов. Ждём соперника.':'Выбери корабль снизу и коснись клетки. Между кораблями — одна клетка.'));
  board(content,true,ready?game.fleet||[]:fleet,[],true);
  if(!ready){
   const ships=el('div','battle-ships');FLEET.forEach((length,i)=>{const b=button('',()=>{selected=i;render();},'battle-ship-choice');b.innerHTML=shipSVG(length,true);b.style.setProperty('--ship-length',length);b.setAttribute('aria-label',`Корабль ${i+1}, ${length} палубы`);b.setAttribute('aria-pressed',String(selected===i));b.classList.toggle('placed',!!fleet[i]);ships.append(b);});content.append(ships);
   const controls=el('div','battle-setup-actions');controls.append(button(vertical?'↕ Повернуть':'↔ Повернуть',()=>{vertical=!vertical;saveFleet();render();},'battle-button'),button('Случайно',()=>{fleet=randomFleet();selected=0;saveFleet();render();},'battle-button'));
   const go=action('В бой!',async()=>{await update('ready',{fleet});prefs.set(draftKey(),null);},'battle-accent');go.disabled=busy||fleet.filter(Boolean).length!==10;controls.append(go);content.append(controls);
  }
  content.append(button('Отменить партию',()=>confirmResign(),'battle-lobby-link'));return;
 }
 const tabs=el('div','battle-field-tabs');for(const [label,value]of [['Поле врага',false],['Мой флот',true]]){const b=button(label,()=>{own=value;render();},'battle-button');b.setAttribute('aria-pressed',String(own===value));tabs.append(b);}content.append(tabs);
 board(content,own,own?game.fleet||[]:[],own?theirs:mine,false);
 const latest=shots.at(-1),feedback=el('p','battle-feedback');feedback.id='battle-feedback';feedback.setAttribute('role','status');feedback.textContent=latest?`${latest.actor===state.user.id?'Твой выстрел':'Соперник'} · ${coordinate(latest.cell)} · ${{miss:'Мимо',hit:'Попадание!',sunk:'Корабль потоплен!'}[latest.result]}`:'Наведи прицел и нажми «ОГОНЬ»';content.append(feedback);
 if(game.reaction&&Date.now()-Date.parse(game.reaction.at)<6000){const text=el('p','battle-reaction',`${game.reaction.user===state.user.id?state.user.name:peerName(game)}: ${game.reaction.text}`);content.append(text);setTimeout(()=>text.remove(),Math.max(0,6000-(Date.now()-Date.parse(game.reaction.at))));}
 if(game.status==='active'){
  const controls=el('div','battle-controls'),fire=button('ОГОНЬ',shoot,'battle-fire');fire.id='battle-fire';fire.setAttribute('aria-label','Огонь по выбранной клетке');controls.append(fire);
  const aimRead=el('div','battle-aim-read');aimRead.id='battle-aim-read';controls.append(aimRead);
  const stick=el('div','battle-stick');stick.id='battle-stick';stick.tabIndex=0;stick.setAttribute('role','group');stick.setAttribute('aria-label','Прицел: двигай стик или используй стрелки клавиатуры');stick.innerHTML='<span class="battle-stick-arrows" aria-hidden="true">✥</span><span class="battle-stick-cap" aria-hidden="true"></span>';controls.append(stick);content.append(controls);bindStick(stick);paintAim();
  const reactions=el('div','battle-reactions');for(const text of ['Мимо!','Огонь!','Повезло…'])reactions.append(button(text,()=>{if(Date.now()-reactionAt<2000)return;reactionAt=Date.now();perform(()=>update('react',{text}));},'battle-button'));content.append(reactions);
  content.append(button('Сдаться…',confirmResign,'battle-lobby-link'));
 }else{content.append(el('p','battle-result',game.winner===state.user.id?'Победа! Флот соперника разбит.':'Бой завершён. Сыграем ещё?'),action('Реванш',async()=>{if(isComputerGame(gameId)){startComputer();return;}const g=await rpc('invite',null,{peer:game.a===state.user.id?game.b:game.a});if(active)setGame(g.id);},'battle-accent'));}
 if(focused&&$(focused))$(focused).focus({preventScroll:true});
 scheduleComputerTurn();
}
function board(content,isOwn,ships,shots,setup){
 const wrap=el('div','battle-board-wrap'),letters=el('div','battle-letters');for(const text of LETTERS)letters.append(el('span','',text));wrap.append(letters);
 const numbers=el('div','battle-numbers');for(let i=1;i<=10;i++)numbers.append(el('span','',String(i)));wrap.append(numbers);
 const ocean=el('div','battle-ocean');ocean.id='battle-ocean';ocean.setAttribute('role','grid');ocean.setAttribute('aria-label',setup?'Расстановка кораблей':isOwn?'Мой флот':'Поле врага');
 ships=ships.filter(Boolean);const revealed=shots.filter(s=>s.result==='sunk'&&Array.isArray(s.sunk)&&s.sunk.every(c=>shots.some(hit=>hit.cell===c&&hit.result!=='miss'))).map(s=>s.sunk);
 const all=new Set(ships.flat()),sunk=new Set(revealed.flat());
 for(let i=0;i<100;i++){
  const cell=button('',()=>{if(setup){if(myReady())return;const cells=shipAt(i,FLEET[selected],vertical);if(!canPlace(fleet.filter((s,n)=>n!==selected&&s),cells)){message('Здесь корабль не помещается или касается другого. Поверни его или выбери другую клетку.');return;}fleet[selected]=cells;while(selected<9&&fleet[selected])selected++;saveFleet();message('');render();}else if(!isOwn){aim=i;paintAim();}},'battle-cell');cell.dataset.cell=String(i);cell.tabIndex=-1;
  const shot=shots.find(s=>s.cell===i);cell.setAttribute('aria-label',coordinate(i)+(shot?' · '+(shot.result==='miss'?'мимо':'попадание'):''));
  if(all.has(i))cell.classList.add('ship');if(sunk.has(i))cell.classList.add('sunk');
  if(shot){cell.classList.add(shot.result==='miss'?'miss':'hit');if(shot.result!=='miss'){const flame=el('span','battle-flame');flame.setAttribute('aria-hidden','true');flame.style.setProperty('--flame-delay',-(i%7)*.23+'s');flame.innerHTML='<i class="battle-fire-texture"></i><i class="battle-fire-core"></i><i class="battle-embers"></i>';cell.append(flame);}}
  ocean.append(cell);
 }
 const live=ships.filter(s=>!revealed.some(r=>r.length===s.length&&s.every(c=>r.includes(c))));
 if(isOwn)addShipSilhouettes(ocean,live);
 addShipSilhouettes(ocean,revealed,true);
 wrap.append(ocean);content.append(wrap);
}
function paintAim(){
 if(!active||!game||game.status!=='active')return;
 root.querySelectorAll('.battle-cell.aim').forEach(n=>n.classList.remove('aim'));if(!own)root.querySelector(`.battle-cell[data-cell="${aim}"]`)?.classList.add('aim');
 const read=$('battle-aim-read');if(read)read.textContent=own?'Мой флот':coordinate(aim);
 const fire=$('battle-fire');if(fire)fire.disabled=busy||animating||own||game.turn!==state.user.id||(game.shots||[]).some(s=>s.actor===state.user.id&&s.cell===aim);
}
function bindStick(stick){
 const step=()=>{if(stickPointer===null)return;aim=moveAim(aim,...stickStep);paintAim();stickTimer=setTimeout(step,150);};
 const move=e=>{const r=stick.getBoundingClientRect(),dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2,dead=r.width*.13;
  stick.querySelector('.battle-stick-cap').style.transform=`translate(calc(-50% + ${Math.max(-32,Math.min(32,dx))}px),calc(-50% + ${Math.max(-32,Math.min(32,dy))}px))`;
  const next=Math.hypot(dx,dy)<dead?[0,0]:Math.abs(dx)>Math.abs(dy)?[Math.sign(dx),0]:[0,Math.sign(dy)];
  if(next[0]!==stickStep[0]||next[1]!==stickStep[1]){clearTimeout(stickTimer);stickStep=next;if(next[0]||next[1]){aim=moveAim(aim,...next);paintAim();stickTimer=setTimeout(step,340);}}
 };
 stick.onpointerdown=e=>{if(stickPointer!==null)return;e.preventDefault();stickPointer=e.pointerId;stick.setPointerCapture(e.pointerId);move(e);};
 stick.onpointermove=e=>{if(e.pointerId===stickPointer){e.preventDefault();move(e);}};
 stick.onpointerup=stick.onpointercancel=stick.onlostpointercapture=stopStick;
 stick.onkeydown=e=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(d){e.preventDefault();aim=moveAim(aim,...d);paintAim();}};
}
function confirmResign(){
 if(busy)return;const content=$('battle-content'),box=el('div','battle-confirm');box.setAttribute('role','group');box.setAttribute('aria-label','Подтверждение завершения партии');box.append(el('p','',game.status==='setup'?'Отменить эту партию?':'Сдаться? Победа будет засчитана сопернику.'),action('Да, завершить',()=>update('resign')),button('Продолжить бой',()=>box.remove(),'battle-button'));content.append(box);box.querySelector('button').focus();box.scrollIntoView({block:'nearest'});
}
async function update(action,data={}){
 const uid=state.user?.id,id=gameId,current=epoch;const result=await rpc(action,id,data);
 if(current!==epoch||uid!==state.user?.id||!active)return;
 game=result;lastSnapshot=JSON.stringify(result);if(['cancelled','declined'].includes(game.status)){gameId=null;game=null;}render();
}
async function perform(fn){
 if(busy||animating||!state.user)return;const current=++epoch,uid=state.user.id;busy=true;paintAim();message('');
 try{await fn();}catch(e){if(active&&uid===state.user?.id)message(problem(e));}
 finally{busy=false;if(active&&uid===state.user?.id){if(current===epoch)render();poll(true);}}
}
async function shoot(){
 if(!game||busy||animating||own||game.status!=='active'||game.turn!==state.user.id)return;
 if((game.shots||[]).some(s=>s.actor===state.user.id&&s.cell===aim))return;
 unlockBattleSound();const uid=state.user.id,id=gameId,current=++epoch,cell=retryShot?.cell??aim;
 aim=cell;retryShot||={cell,nonce:crypto.randomUUID()};busy=true;paintAim();message('');
 try{
  const result=await rpc('shoot',id,retryShot);
  if(current!==epoch||!active||uid!==state.user?.id)return;
  const shot=result.shots.find(s=>s.nonce===retryShot.nonce);retryShot=null;
  if(shot)await torpedo(shot);
  if(current!==epoch||!active||uid!==state.user?.id)return;
  game=result;lastSnapshot=JSON.stringify(result);render();
 }catch(e){if(current===epoch&&active){if(e.status)retryShot=null;message(e.status?problem(e):'Ответ на выстрел не получен. Нажми «ОГОНЬ» для проверки и повтора — второго выстрела не будет.');}}
 finally{busy=false;if(active&&current===epoch){paintAim();poll(true);scheduleComputerTurn();}}
}
function scheduleComputerTurn(){
 if(computerTimer||!active||document.hidden||busy||animating||!isComputerGame(gameId)||game?.status!=='active'||game.turn!==COMPUTER)return;
 const current=epoch,uid=state.user.id,id=gameId;
 computerTimer=setTimeout(async()=>{
  computerTimer=null;if(current!==epoch||!active||document.hidden||uid!==state.user?.id||busy||animating)return;
  busy=true;const wasOwn=own;
  try{
   const next=await rpc('computer-turn',id),shot=next.shots.at(-1);
   if(current!==epoch||uid!==state.user?.id||!active)return;
   own=true;render();if(shot?.actor===COMPUTER)await torpedo(shot);
   if(current!==epoch||uid!==state.user?.id||!active)return;
   game=next;lastSnapshot=JSON.stringify(next);own=wasOwn;render();
  }catch(e){if(current===epoch&&active)message(problem(e));}
  finally{busy=false;if(current===epoch&&active){own=wasOwn;paintAim();scheduleComputerTurn();}}
 },850);
}
async function torpedo(shot){
 animating=true;paintAim();const ocean=$('battle-ocean');if(!ocean){animating=false;return;}
 battleSound('sonar');const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const rocket=el('span','battle-torpedo');rocket.setAttribute('aria-hidden','true');rocket.style.left=((shot.cell%10+.5)*10)+'%';ocean.append(rocket);
 if(!reduce){animation=rocket.animate([{top:'100%'},{top:((Math.floor(shot.cell/10)+.5)*10)+'%'}],{duration:800,easing:'linear',fill:'forwards'});try{await animation.finished;}catch{rocket.remove();return;}}
 if(!active||document.hidden){rocket.remove();animating=false;return;}
 rocket.remove();battleSound(shot.result);const impact=el('span','battle-impact '+(shot.result==='miss'?'splash':'explosion'));impact.style.left=((shot.cell%10+.5)*10)+'%';impact.style.top=((Math.floor(shot.cell/10)+.5)*10)+'%';ocean.append(impact);
 await new Promise(resolve=>{finishImpact=resolve;animationTimer=setTimeout(resolve,reduce?60:400);});finishImpact=null;impact.remove();animating=false;
}
async function poll(force=false){
 if(active&&isComputerGame(gameId)){
  if(!state.user||document.hidden||busy||animating)return;
  const saved=savedComputer();if(saved?.id===gameId){const next=computerView(saved),signature=JSON.stringify(next);if(signature!==lastSnapshot){game=next;lastSnapshot=signature;render();}scheduleComputerTurn();}return;
 }
 if(!state.user||document.hidden||loading||busy||animating||(!force&&!active&&Date.now()-lastLobby<5000))return;
 const uid=state.user.id,current=epoch,id=active?gameId:null;loading=true;
 try{
  const data=await rpc(id?'get':'lobby',id);
  if(uid!==state.user?.id||current!==epoch)return;
  owner=uid;
  if(id){
   const before=game,signature=JSON.stringify(data);
   if(signature!==lastSnapshot){
    const last=data.shots?.at(-1),previous=before?.shots?.at(-1);
    if(before&&last&&last.id!==previous?.id&&last.actor!==uid&&!own&&data.status!=='setup'){
     // Вражеский выстрел показываем на своём поле, затем возвращаем выбранную вкладку.
     const wasOwn=own;own=true;render();await torpedo(last);own=wasOwn;
    }else if(before&&last&&last.id!==previous?.id&&last.actor!==uid&&own)await torpedo(last);
    if(current!==epoch||!active||uid!==state.user?.id)return;
    game=data;if(retryShot&&data.shots.some(s=>s.nonce===retryShot.nonce))retryShot=null;lastSnapshot=signature;render();
   }
   if(Date.now()-lastLobby>5000){const next=await rpc('lobby');if(uid===state.user?.id&&current===epoch){lobby=next;lastLobby=Date.now();renderPins();}}
  }else{
   if(!data||!Array.isArray(data.games)||!Array.isArray(data.live)||!Array.isArray(data.ranking))throw Error('Неверный ответ игры');
   const changed=JSON.stringify(lobby)!==JSON.stringify(data);lobby=data;lastLobby=Date.now();renderPins();if(active&&changed)render();
  }
  if(active)message('');
 }catch(e){if(active&&uid===state.user?.id&&current===epoch)message(e.status?problem(e):'Нет связи с игрой. Партия сохранена. Повторим подключение автоматически.');}
 finally{loading=false;}
}
export function initBattle(){
 $('battle-open').onclick=()=>openBattle();
 timer=setInterval(()=>poll(),2500);
 window.addEventListener('online',()=>poll(true));
 window.addEventListener('popstate',()=>{if(location.hash==='#battle'&&state.user)openBattle(null,false);else closeBattle(false);});
 document.addEventListener('visibilitychange',()=>{stopEffects();if(!document.hidden)poll(true);});
 document.addEventListener('mayak-context-changed',()=>{
  if(!state.user||owner&&owner!==state.user.id){closeBattle(false);computerCache=null;computerUnsaved=false;owner=null;game=null;gameId=null;lobby={games:[],live:[],ranking:[]};$('battle-pins').replaceChildren();$('battle-pins').hidden=true;$('battle-badge').hidden=true;if(location.hash==='#battle')history.replaceState(null,'',location.pathname+location.search);}
  poll(true);
 });
}
