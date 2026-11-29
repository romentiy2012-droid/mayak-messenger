const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {database,IDS}=require('./battle-db.cjs');
const [A,B,C,D]=IDS;
const model=()=>import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('js/battle-model.js','utf8')).toString('base64'));
test('battle: server authority, private fleet, invitations, ready, hits, sinking, finish and ranking',async()=>{
 const {db,as,call}=await database();try{
  const m=await model(),fleet=m.randomFleet();
  for(const id of [null,D])await assert.rejects(call(id,'lobby'));
  for(const id of [A,C]){await assert.rejects(as(id,()=>db.query('select * from mayak_private.battles')));await assert.rejects(as(id,()=>db.query('select mayak_private.battle_view(null,$1)',[A])));}
  await assert.rejects(call(A,'invite',null,{peer:A}));await assert.rejects(call(A,'invite',null,{peer:D}));
  let g=await call(A,'invite',null,{peer:B});const id=g.id;assert.equal(g.status,'invited');assert.equal((await call(B,'invite',null,{peer:A})).id,id);
  await assert.rejects(call(C,'get',id));await assert.rejects(call(C,'accept',id));await assert.rejects(call(A,'accept',id));
  g=await call(B,'accept',id);assert.equal(g.status,'setup');
  await assert.rejects(call(A,'ready',id,{fleet:[[0]]}));
  const touching=[[0,1,2,3],[20,21,22],[40,41,42],[60,61],[64,65],[80,81],[9],[29],[49],[69]]; // valid fleet
  assert.equal((await db.query('select mayak_private.battle_validate($1) ok',[JSON.stringify(touching)])).rows[0].ok,true);
  for(const invalid of [null,{},touching.map((s,i)=>i===6?[4]:s),touching.map((s,i)=>i===0?[8,9,10,11]:s),touching.map((s,i)=>i===0?[0,1,2,2]:s),touching.map((s,i)=>i===0?[0,1,2,3.1]:s)])await assert.rejects(call(A,'ready',id,{fleet:invalid}));
  await call(A,'ready',id,{fleet});g=await call(B,'get',id);assert.equal(g.fleet,null);assert.equal('fleet_a' in g,false);assert.equal('fleet_b' in g,false);
  g=await call(B,'ready',id,{fleet});assert.equal(g.status,'active');
  const shooter=g.turn,other=shooter===A?B:A;
  await assert.rejects(call(other,'shoot',id,{cell:0,nonce:crypto.randomUUID()}));
  const water=Array.from({length:100},(_,i)=>i).find(c=>!fleet.flat().includes(c)),nonce=crypto.randomUUID();
  g=await call(shooter,'shoot',id,{cell:water,nonce});assert.equal(g.shots[0].result,'miss');assert.equal(g.turn,other);
  assert.equal((await call(shooter,'shoot',id,{cell:water,nonce})).shots.length,1);
  await assert.rejects(call(shooter,'shoot',id,{cell:(water+1)%100,nonce}));
  let shot;
  for(const ship of fleet)for(const cell of ship){g=await call(other,'shoot',id,{cell,nonce:crypto.randomUUID()});shot=g.shots.at(-1);assert.equal(g.turn,other);if(cell===ship.at(-1)){assert.equal(shot.result,'sunk');assert.deepEqual(shot.sunk,ship);}else{assert.equal(shot.result,'hit');assert.equal(shot.sunk,null);}}
  assert.equal(g.status,'finished');assert.equal(g.winner,other);assert.equal(g.enemy_remaining.length,0);
  await assert.rejects(call(other,'shoot',id,{cell:water,nonce:crypto.randomUUID()}));
  const lobby=await call(C,'lobby');assert.equal(lobby.live.length,0);assert.equal(lobby.games.length,0);assert.equal(lobby.ranking.find(r=>r.id===other).wins,1);
  g=await call(A,'invite',null,{peer:B});await call(B,'decline',g.id);g=await call(A,'invite',null,{peer:B});await call(A,'cancel',g.id);
  g=await call(A,'invite',null,{peer:B});await call(B,'accept',g.id);await call(A,'resign',g.id);assert.equal((await call(A,'get',g.id)).status,'cancelled');
 }finally{await db.close();}
});
test('battle: manual/random fleet, geometry, no touching and edge-clamped aiming',async()=>{
 const m=await model();assert.equal(m.coordinate(64),'Д7');assert.equal(m.shipAt(9,2,false),null);assert.equal(m.shipAt(90,2,true),null);assert.equal(m.canPlace([[0]],[11]),false);
 assert.equal(m.moveAim(0,-1,-1),0);assert.equal(m.moveAim(99,1,1),99);assert.equal(m.moveAim(9,1,0),9);
 const {db}=await database();try{for(let i=0;i<40;i++){const fleet=m.randomFleet();assert.equal((await db.query('select mayak_private.battle_validate($1) ok',[JSON.stringify(fleet)])).rows[0].ok,true);}}finally{await db.close();}
});
test('battle: active lobby exposes only names, reactions throttled, removed member rejected',async()=>{
 const {db,call}=await database();try{
  const {randomFleet}=await model(),fleet=randomFleet();let g=await call(A,'invite',null,{peer:B});await call(B,'accept',g.id);await call(A,'ready',g.id,{fleet});g=await call(B,'ready',g.id,{fleet});
  const live=(await call(C,'lobby')).live[0];assert.deepEqual(Object.keys(live).sort(),['id','name_a','name_b']);
  await call(A,'react',g.id,{text:'Огонь!'});await call(B,'react',g.id,{text:'Мимо!'});await assert.rejects(call(A,'react',g.id,{text:'Огонь!'}));await assert.rejects(call(B,'react',g.id,{text:'bad'}));
  await db.query('delete from mayak_members where id=$1',[A]);await assert.rejects(call(A,'get',g.id));await call(B,'resign',g.id);
 }finally{await db.close();}
});
