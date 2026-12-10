// Одиночная партия хранится только на устройстве. В рейтинг компании не входит.
import {FLEET,shipAt,canPlace,randomFleet,remaining} from './battle-model.js';

export const COMPUTER = 'computer';
export const isComputerGame = id => typeof id === 'string' && id.startsWith('computer:');
const fail = text => {throw Object.assign(Error(text),{status:400});};
export function validFleet(fleet) {
  return Array.isArray(fleet) && fleet.length===10 && fleet.every((s,i)=>
    Array.isArray(s) && s.length===FLEET[i] && s.every(Number.isInteger) &&
    [false,true].some(v=>JSON.stringify(shipAt(s[0],s.length,v))===JSON.stringify(s)) && canPlace(fleet.slice(0,i),s));
}
export function createComputerGame(user,random=Math.random) {
  return {version:1,id:'computer:'+crypto.randomUUID(),a:user.id,b:COMPUTER,name_a:user.name,name_b:'Компьютер',
    status:'setup',ready_a:false,ready_b:true,fleet:null,computer_fleet:randomFleet(random),shots:[],turn:user.id,winner:null};
}
export function validComputerGame(g,owner) {
  if(!g || g.version!==1 || !isComputerGame(g.id) || g.a!==owner || g.b!==COMPUTER ||
    !['setup','active','finished','cancelled'].includes(g.status) || !validFleet(g.computer_fleet) ||
    (g.fleet!==null&&!validFleet(g.fleet)) || !Array.isArray(g.shots) || g.shots.length>200 ||
    ![owner,COMPUTER].includes(g.turn))return false;
  if(g.status!=='setup'&&g.status!=='cancelled'&&!validFleet(g.fleet))return false;
  const seen=new Set();
  return g.shots.every(s=>{
    const key=s.actor+':'+s.cell;
    if(![owner,COMPUTER].includes(s.actor)||!Number.isInteger(s.cell)||s.cell<0||s.cell>99||
      !['hit','miss','sunk'].includes(s.result)||seen.has(key))return false;
    seen.add(key);return !s.sunk || Array.isArray(s.sunk)&&s.sunk.every(c=>Number.isInteger(c)&&c>=0&&c<100);
  });
}
export function computerView(g) {
  // computer_fleet никогда не передаётся отрисовке; снимок не позволяет менять партию.
  const {computer_fleet,...view}=g;
  return JSON.parse(JSON.stringify({...view,enemy_remaining:remaining(computer_fleet,g.shots.filter(s=>s.actor===g.a))}));
}
function fire(g,actor,cell,nonce) {
  const previous=g.shots.find(s=>s.actor===actor&&s.nonce===nonce);
  if(previous){if(previous.cell!==cell)fail('Повтор выстрела относится к другой клетке.');return;}
  if(g.status!=='active'||g.turn!==actor)fail('Сейчас ход соперника.');
  if(!Number.isInteger(cell)||cell<0||cell>99)fail('Выбери клетку поля.');
  if(g.shots.some(s=>s.actor===actor&&s.cell===cell))fail('В эту клетку уже стреляли.');
  const target=actor===g.a?g.computer_fleet:g.fleet,ship=target.find(s=>s.includes(cell));
  const hits=new Set(g.shots.filter(s=>s.actor===actor&&s.result!=='miss').map(s=>s.cell));hits.add(cell);
  const sunk=ship&&ship.every(c=>hits.has(c)),result=!ship?'miss':sunk?'sunk':'hit';
  g.shots.push({id:g.shots.length+1,actor,cell,nonce,result,sunk:sunk?[...ship]:null});
  if(!ship)g.turn=actor===g.a?COMPUTER:g.a;
  if(target.every(s=>s.every(c=>hits.has(c)))){g.status='finished';g.winner=actor;}
}
// На входе только известные компьютеру результаты выстрелов, без флота игрока.
export function chooseComputerCell(shots,random=Math.random) {
  const fired=new Set(shots.map(s=>s.cell)),sunk=new Set(shots.flatMap(s=>s.sunk||[]));
  const blocked=new Set(fired);
  for(const c of sunk)for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++){
    const xx=c%10+x,yy=Math.floor(c/10)+y;if(xx>=0&&xx<10&&yy>=0&&yy<10)blocked.add(yy*10+xx);
  }
  const hits=shots.filter(s=>s.result!=='miss'&&!sunk.has(s.cell)).map(s=>s.cell),groups=[];
  const rest=new Set(hits);
  while(rest.size){const group=[rest.values().next().value];rest.delete(group[0]);
    for(let i=0;i<group.length;i++)for(const c of [...rest])if(Math.abs(c%10-group[i]%10)+Math.abs(Math.floor(c/10)-Math.floor(group[i]/10))===1){group.push(c);rest.delete(c);}
    groups.push(group);
  }
  groups.sort((a,b)=>b.length-a.length);
  for(const group of groups){
    const candidates=new Set(),horizontal=group.length>1&&group.every(c=>Math.floor(c/10)===Math.floor(group[0]/10));
    for(const c of group)for(const [dx,dy]of (group.length===1?[[1,0],[-1,0],[0,1],[0,-1]]:horizontal?[[1,0],[-1,0]]:[[0,1],[0,-1]])){
      const x=c%10+dx,y=Math.floor(c/10)+dy,n=y*10+x;
      if(x>=0&&x<10&&y>=0&&y<10&&!blocked.has(n))candidates.add(n);
    }
    if(candidates.size){const list=[...candidates];return list[Math.floor(random()*list.length)];}
  }
  const options=Array.from({length:100},(_,i)=>i).filter(c=>!blocked.has(c));
  // Шахматный поиск, пока среди непотопленных есть многопалубные корабли.
  const lengths=[...FLEET];for(const s of shots.filter(s=>s.result==='sunk')){const i=lengths.indexOf(s.sunk.length);if(i>=0)lengths.splice(i,1);}
  const parity=lengths.some(n=>n>1)?options.filter(c=>(c%10+Math.floor(c/10))%2===0):[];
  const choices=parity.length?parity:options.length?options:Array.from({length:100},(_,i)=>i).filter(c=>!fired.has(c));
  return choices.length?choices[Math.floor(random()*choices.length)]:null;
}
export function computerAction(g,action,data={}) {
  if(action==='ready'){
    if(g.status!=='setup'||g.ready_a)fail('Флот уже готов.');
    if(!validFleet(data.fleet))fail('Проверь расстановку кораблей.');
    g.fleet=data.fleet.map(s=>[...s]);g.ready_a=true;g.status='active';
  }else if(action==='shoot')fire(g,g.a,data.cell,data.nonce);
  else if(action==='computer-turn'){
    if(g.status==='active'&&g.turn===COMPUTER){const cell=chooseComputerCell(g.shots.filter(s=>s.actor===COMPUTER));if(cell!==null)fire(g,COMPUTER,cell,crypto.randomUUID());}
  }else if(action==='resign'){
    if(g.status==='setup')g.status='cancelled';else if(g.status==='active'){g.status='finished';g.winner=COMPUTER;}
  }else if(action==='react')g.reaction={user:g.a,text:String(data.text).slice(0,30),at:new Date().toISOString()};
  else if(action!=='get')fail('Неизвестное действие игры.');
  return computerView(g);
}
