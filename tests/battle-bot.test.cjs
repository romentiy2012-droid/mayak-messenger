const {test}=require('node:test'),assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const load=()=>import('data:text/javascript;base64,'+Buffer.from(buildSync({entryPoints:['js/battle-bot.js'],bundle:true,format:'esm',write:false}).outputFiles[0].text).toString('base64'));
const fleet=[[0,1,2,3],[20,21,22],[40,41,42],[60,61],[64,65],[80,81],[9],[29],[49],[69]],user={id:'player',name:'Роман'};
test('computer: validates fleets, hides enemy, idempotent hits, sink only on last hit, winner and rematch isolation',async()=>{
 const m=await load(),g=m.createComputerGame(user);g.computer_fleet=fleet.map(s=>[...s]);
 assert.ok(m.validComputerGame(g,user.id));assert.equal(m.validComputerGame(g,'other'),false);
 assert.equal(m.validFleet(fleet),true);assert.equal(m.validFleet(fleet.map((s,i)=>i===0?[0,1,2,4]:s)),false);
 assert.equal(m.validFleet(fleet.map((s,i)=>i===9?[100]:s)),false);
 assert.throws(()=>m.computerAction(g,'ready',{fleet:[[0]]}));
 let view=m.computerAction(g,'ready',{fleet});assert.equal(view.status,'active');assert.equal('computer_fleet' in view,false);
 for(const ship of fleet)for(const cell of ship){const nonce='shot:'+cell;view=m.computerAction(g,'shoot',{cell,nonce});const n=view.shots.length;
  assert.equal(m.computerAction(g,'shoot',{cell,nonce}).shots.length,n);
  assert.throws(()=>m.computerAction(g,'shoot',{cell:(cell+1)%100,nonce}));
  const last=view.shots.at(-1);assert.equal(last.result,cell===ship.at(-1)?'sunk':'hit');assert.deepEqual(last.sunk,cell===ship.at(-1)?ship:null);
 }
 assert.equal(view.winner,user.id);assert.equal(view.status,'finished');assert.equal(view.enemy_remaining.length,0);
 assert.throws(()=>m.computerAction(g,'shoot',{cell:4,nonce:'new'}));
 view.shots[0].cell=99;assert.equal(g.shots[0].cell,0);
 const fresh=m.createComputerGame(user);assert.notEqual(fresh.id,g.id);assert.equal(fresh.shots.length,0);
});
test('computer: pursuit uses only shot history, follows axis, respects edges and known sunk borders',async()=>{
 const m=await load(),shot=(cell,result='hit',sunk=null)=>({cell,result,sunk});
 for(let i=0;i<30;i++)assert.ok([1,10].includes(m.chooseComputerCell([shot(0)],Math.random)));
 for(let i=0;i<20;i++)assert.ok([31,34].includes(m.chooseComputerCell([shot(32),shot(33)],Math.random)));
 for(let i=0;i<20;i++)assert.ok([13,43].includes(m.chooseComputerCell([shot(23),shot(33)],Math.random)));
 const history=[shot(0),shot(1,'sunk',[0,1])];for(let i=0;i<30;i++)assert.ok(![0,1,2,10,11,12].includes(m.chooseComputerCell(history)));
 assert.equal(m.chooseComputerCell(Array.from({length:100},(_,cell)=>shot(cell,'miss'))),null);
});
test('computer: complete fair games terminate with legal distinct shots; interrupted game serializes and resumes',async()=>{
 const m=await load();
 for(let round=0;round<12;round++){
  let g=m.createComputerGame(user);m.computerAction(g,'ready',{fleet});
  for(let turn=0;g.status==='active'&&turn<201;turn++){
   if(g.turn===m.COMPUTER)m.computerAction(g,'computer-turn');
   else{const cell=m.chooseComputerCell(g.shots.filter(s=>s.actor===user.id));m.computerAction(g,'shoot',{cell,nonce:crypto.randomUUID()});}
   g=JSON.parse(JSON.stringify(g));assert.ok(m.validComputerGame(g,user.id));
  }
  assert.equal(g.status,'finished');assert.ok([user.id,m.COMPUTER].includes(g.winner));
 }
 const setup=m.createComputerGame(user);assert.equal(m.computerAction(setup,'resign').status,'cancelled');
 const active=m.createComputerGame(user);m.computerAction(active,'ready',{fleet});assert.equal(m.computerAction(active,'resign').winner,m.COMPUTER);
});
