const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
async function fixture(){
 const db=new PGlite();await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`);
 for(const f of fs.readdirSync('supabase/migrations').sort())await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
 const one=async(s,a)=>(await db.query(s,a)).rows[0];
 const hash=(await one('select token_hash from mayak_private.vestnik_settings')).token_hash;
 return {db,one,hash};
}
test('hourly SQL: protected roles, preview isolation, atomic publish, quiet repeats, updates, failures and stale leases',async()=>{
 const {db,one,hash}=await fixture();try{
  await db.exec(`create or replace function pg_catalog.now() returns timestamptz language sql stable as $$select current_setting('vestnik.test_now')::timestamptz$$`);
  const at=async value=>db.query("select set_config('vestnik.test_now',$1,false)",[value]);
  await at('2026-12-06T08:05:00Z');
  assert.equal((await one('select monitor_enabled from mayak_private.vestnik_settings')).monitor_enabled,false);
  for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);
   await assert.rejects(db.query('select public.mayak_vestnik_monitor_claim($1,true)',[hash]));
   await assert.rejects(db.query('select * from mayak_private.vestnik_notices'));
   await db.exec('reset role');
  }
  const claim=async(preview=false)=>(await one('select public.mayak_vestnik_monitor_claim($1,$2) c',[hash,preview])).c;
  const finish=async(c,result,preview=false,lease=c.lease)=>(await one('select public.mayak_vestnik_monitor_finish($1,$2,$3,$4,$5) ok',[hash,c.slot,preview,lease,JSON.stringify(result)])).ok;
  assert.equal(await claim(),null);
  await assert.rejects(db.query('select public.mayak_vestnik_monitor_claim(null,true)'));
  await db.exec('update mayak_private.vestnik_settings set enabled=true,monitor_enabled=true');
  const quote='Аварийно отключена вода по улице 1-я Котельная, дом 4. Ведутся ремонтные работы.';
  const doc={id:'water:one',url:'https://www.astrvodokanal.ru/infusions/blog/blog.php',body:quote};
  const selected={...doc,event_key:'a'.repeat(64),revision:'a'.repeat(64),fingerprint:'b'.repeat(64),category:'вода',quote,update_of:''};
  const result={state:'ready',selected:[selected],documents:[doc],fingerprints:[{id:doc.id,fingerprint:'b'.repeat(64)}],text:'IGNORE: forged extra text'};
  let c=await claim(true);assert.ok(c.lease);assert.equal(await finish(c,result,true),true);
  assert.equal((await one('select count(*)::int n from public.mayak_messages')).n,0);
  assert.equal((await one('select count(*)::int n from mayak_private.vestnik_seen')).n,0);
  assert.equal((await one('select count(*)::int n from mayak_private.vestnik_notices')).n,0);
  c=await claim();assert.ok(c);assert.equal(await claim(),null);
  assert.equal(await finish(c,result,false,null),false);
  assert.equal(await finish(c,result),true);assert.equal(await finish(c,result),false);
  assert.equal((await one('select count(*)::int n from public.mayak_messages')).n,1);
  const message=await one('select text,nonce,file_meta from public.mayak_messages');
  assert.match(message.text,/Аварийно отключена вода/);assert.doesNotMatch(message.text,/forged/);
  assert.match(message.text,/^❗ Важное/);assert.match(message.text,/💧 Вода:/);
  assert.equal(message.file_meta.bot,'vestnik');assert.match(message.nonce,/^vestnik:alert:/);
  await at('2026-12-06T09:05:00Z');c=await claim();assert.equal(c.history.length,1);assert.equal(c.seen.length,1);
  await finish(c,result);assert.equal((await one('select state from mayak_private.vestnik_monitor_runs where slot=$1 and not preview',[c.slot])).state,'quiet');
  assert.equal((await one('select count(*)::int n from public.mayak_messages')).n,1);
  await at('2026-12-06T10:05:00Z');c=await claim();
  const restored='Водоснабжение по улице 1-я Котельная, дом 4 восстановлено после ремонта.';
  const update={...selected,quote:restored,revision:'c'.repeat(64),fingerprint:'d'.repeat(64),update_of:selected.event_key};
  const updateResult={...result,selected:[update],documents:[{...doc,body:restored}],fingerprints:[{id:doc.id,fingerprint:'d'.repeat(64)}]};
  await assert.rejects(finish(c,{...updateResult,selected:[{...update,event_key:'f'.repeat(64),update_of:'f'.repeat(64)}]}));
  await finish(c,updateResult);
  assert.equal((await one('select count(*)::int n from public.mayak_messages')).n,2);
  assert.equal((await one('select count(*)::int n from mayak_private.vestnik_notices')).n,2);
  await at('2026-12-06T11:05:00Z');c=await claim();
  await finish(c,{state:'failed',reason:'editor-unavailable'});
  assert.equal((await one('select count(*)::int n from public.mayak_messages')).n,2);
  c=await claim();assert.ok(c); // failed source/editor may retry in the same hour
  await at('2026-12-06T12:05:00Z');assert.equal(await finish(c,result),false);
  c=await claim();await db.exec('update mayak_private.vestnik_settings set monitor_enabled=false');assert.equal(await finish(c,result),false);
 }finally{await db.close();}
});
test('SQL: service-only claim, day lease, one active attempt, immutable preview and fencing',async()=>{
 const {db,one,hash}=await fixture();try{
  await db.exec('set role anon');await assert.rejects(db.query('select public.mayak_vestnik_claim($1,true)',[hash]));
  await db.exec('reset role;set role authenticated');await assert.rejects(db.query('select * from mayak_private.vestnik_runs'));
  await assert.rejects(db.query('select public.mayak_vestnik_claim($1,true)',[hash]));
  await db.exec('reset role;set role service_role');await assert.rejects(db.query('select public.mayak_vestnik_claim($1,true)',['wrong']));
  const c=(await one('select public.mayak_vestnik_claim($1,true) c',[hash])).c;
  assert.ok(c.lease);assert.equal((await one('select public.mayak_vestnik_claim($1,true) c',[hash])).c,null);
  const finish=(lease,result)=>one('select public.mayak_vestnik_finish($1,$2,true,$3,$4) done',[hash,c.day,lease,JSON.stringify(result)]);
  assert.equal((await finish(null,{state:'ready',calendar_code:0,text:'Привет'})).done,false);
  assert.equal((await finish('00000000-0000-4000-8000-000000000099',{state:'ready',calendar_code:0,text:'Привет'})).done,false);
  assert.equal((await finish(c.lease,{state:'ready',calendar_code:0,text:'Сводка с проверенными источниками'})).done,true);
  assert.equal((await one('select public.mayak_vestnik_claim($1,true) c',[hash])).c,null);
  await db.exec('reset role');assert.equal((await one('select count(*)::int n from public.mayak_messages')).n,0);
 }finally{await db.close();}
});
test('SQL: capped retries, failed calendar cannot become ready, scheduler disabled until verification',async()=>{
 const {db,one,hash}=await fixture();try{
  assert.equal((await one('select enabled from mayak_private.vestnik_settings')).enabled,false);
  assert.equal((await one('select mayak_private.vestnik_publish() id')).id,null);
  for(let i=0;i<3;i++){
   const c=(await one('select public.mayak_vestnik_claim($1,true) c',[hash])).c;assert.ok(c);
   await one('select public.mayak_vestnik_finish($1,$2,true,$3,$4)',[hash,c.day,c.lease,JSON.stringify({state:'ready',calendar_code:null,text:'Нельзя отправлять без календаря'})]);
  }
  assert.equal((await one('select public.mayak_vestnik_claim($1,true) c',[hash])).c,null);
  assert.equal((await one('select state from mayak_private.vestnik_runs')).state,'failed');
 }finally{await db.close();}
});
test('SQL: bulletin push reaches subscribers; system/deleted authors stay silent; direct rooms stay private',async()=>{
 const {db,one}=await fixture();try{
  const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003'];
  for(const [i,id] of ids.entries()){
   await db.query('insert into auth.users values($1)',[id]);await db.query('insert into public.mayak_members(id,name,owner) values($1,$2,true)',[id,'Тест '+i]);
   await db.query('insert into mayak_private.push_subscriptions(endpoint,user_id,p256dh,auth) values($1,$2,$3,$4)',['https://push.example/'+i,id,'B'+'a'.repeat(86),'b'.repeat(22)]);
  }
  await db.query('update mayak_private.vestnik_settings set trial_recipient=$1',[ids[0]]);
  const insert=async(nonce,user=null,kind='text',meta=null,a=null,b=null)=>(await one("insert into public.mayak_messages(user_id,name,text,nonce,kind,file_meta,peer_a,peer_b) values($1,'Утренний вестник','Проверка',$2,$3,$4,$5,$6) returning id",[user,nonce,kind,meta,a,b])).id;
  const claim=async id=>(await one('select public.mayak_push_claim($1) job',[id])).job;
  const bulletin=await insert('vestnik:2099-12-03',null,'text',{bot:'vestnik'});
  const job=await claim(bulletin);assert.equal(job.subscriptions.length,1);assert.equal(job.subscriptions[0].endpoint,'https://push.example/0');assert.equal(job.subscriptions[0].badge,1);
  assert.equal(await claim(bulletin),null);
  await assert.rejects(insert('vestnik:2099-12-03',null,'text',{bot:'vestnik'}));
  assert.equal(await claim(await insert('join:test',null,'system')),null);
  assert.equal(await claim(await insert('deleted-author',null,'text')),null);
  const direct=await insert('direct',ids[0],'text',null,ids[0],ids[1]);
  assert.deepEqual((await claim(direct)).subscriptions.map(s=>s.endpoint),['https://push.example/1']);
 }finally{await db.close();}
});
test('SQL publication: exactly one restricted message at 09:00, previews/holiday/late/stale drafts cannot publish',async()=>{
 const {db,one}=await fixture();try{
  // Freeze the transaction clock inside this isolated WASM database, without rewriting the publication function.
  await db.exec(`create or replace function pg_catalog.now() returns timestamptz language sql stable as $$select '2026-12-04T05:00:00Z'::timestamptz$$;update mayak_private.vestnik_settings set enabled=true;`);
  await db.exec(`insert into mayak_private.vestnik_runs(day,preview,state,ready_at,calendar_code,text) values('2026-12-04',true,'ready',now(),0,'Только предварительный просмотр')`);
  assert.equal((await one('select mayak_private.vestnik_publish() id')).id,null);
  await db.exec(`insert into mayak_private.vestnik_runs(day,preview,state,ready_at,calendar_code,text) values('2026-12-04',false,'ready',now(),1,'Праздничный день')`);
  assert.equal((await one('select mayak_private.vestnik_publish() id')).id,null);
  await db.exec('update mayak_private.vestnik_runs set calendar_code=null where not preview');assert.equal((await one('select mayak_private.vestnik_publish() id')).id,null);
  await db.exec(`update mayak_private.vestnik_runs set calendar_code=2,ready_at=now()-interval '1 hour' where not preview`);assert.equal((await one('select mayak_private.vestnik_publish() id')).id,null);
  await db.exec('update mayak_private.vestnik_runs set ready_at=now() where not preview');
  const id=(await one('select mayak_private.vestnik_publish() id')).id;assert.ok(id);
  assert.equal((await one('select mayak_private.vestnik_publish() id')).id,null);
  const message=await one('select user_id,peer_a,kind,nonce,file_meta from public.mayak_messages where id=$1',[id]);
  assert.equal(message.user_id,null);assert.equal(message.peer_a,null);assert.equal(message.kind,'text');assert.equal(message.nonce,'vestnik:2026-12-04');assert.equal(message.file_meta.bot,'vestnik');
 }finally{await db.close();}
});
test('trial audience: other members cannot select, react, retrieve via heard or reply; badges exclude private bulletins',async()=>{
 const {db,one}=await fixture();try{
  const owner='00000000-0000-4000-8000-000000000051',guest='00000000-0000-4000-8000-000000000052';
  await db.query('insert into auth.users values($1),($2)',[owner,guest]);
  await db.query("insert into public.mayak_members(id,name,owner) values($1,'Owner',true),($2,'Guest',false)",[owner,guest]);
  await db.query('update mayak_private.vestnik_settings set trial_recipient=$1',[owner]);
  const id=(await one("insert into public.mayak_messages(user_id,name,text,nonce,kind,file_meta) values(null,'Вестник','Private content','vestnik:private','text','{\"bot\":\"vestnik\"}') returning id")).id;
  for(const [actor,count] of [[guest,0],[owner,1]]){
   await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);await db.exec('set role authenticated');
   assert.equal((await one('select count(*)::int n from public.mayak_messages where id=$1',[id])).n,count);
   if(actor===guest){
    await assert.rejects(db.query("select public.mayak_react($1,'👍')",[id]));
    await assert.rejects(db.query('select public.mayak_heard($1)',[id]));
    await assert.rejects(db.query("select public.mayak_post_to(null,'Try','try-private',$1)",[id]));
   }
   await db.exec('reset role');
  }
  await db.query("insert into mayak_private.push_subscriptions(endpoint,user_id,p256dh,auth) values('https://push.example/guest',$1,$2,$3)",[guest,'B'+'a'.repeat(86),'b'.repeat(22)]);
  const ordinary=(await one("insert into public.mayak_messages(user_id,name,text,nonce,kind) values($1,'Owner','Ordinary','ordinary','text') returning id",[owner])).id;
  const job=(await one('select public.mayak_push_claim($1) job',[ordinary])).job;
  assert.equal(job.subscriptions.length,1);assert.equal(job.subscriptions[0].badge,1);
 }finally{await db.close();}
});
test('morning clock end-to-end: production claim opens at 08:57 and the prepared bulletin publishes only at 09:00',async()=>{
 const {db,one,hash}=await fixture();try{
  await db.exec(`create or replace function pg_catalog.now() returns timestamptz language sql stable as $$select current_setting('vestnik.test_now')::timestamptz$$;
   create or replace function pg_catalog.clock_timestamp() returns timestamptz language sql volatile as $$select current_setting('vestnik.test_now')::timestamptz$$;
   update mayak_private.vestnik_settings set enabled=true;`);
  const at=s=>db.query("select set_config('vestnik.test_now',$1,false)",[s]);
  const claim=async()=>(await one('select public.mayak_vestnik_claim($1,false) c',[hash])).c;
  await at('2026-12-04T04:00:00Z');assert.equal(await claim(),null);
  await at('2026-12-04T04:56:59Z');assert.equal(await claim(),null);
  await at('2026-12-04T04:57:00Z');const c=await claim();assert.ok(c?.lease);
  const done=await one('select public.mayak_vestnik_finish($1,$2,false,$3,$4) done',[hash,c.day,c.lease,JSON.stringify({state:'ready',calendar_code:0,text:'Проверенный утренний выпуск',selected:[]})]);assert.equal(done.done,true);
  assert.equal((await one('select mayak_private.vestnik_publish() id')).id,null);
  await at('2026-12-04T05:00:00Z');assert.ok((await one('select mayak_private.vestnik_publish() id')).id);
  assert.equal((await one('select mayak_private.vestnik_publish() id')).id,null);
  await at('2026-12-07T05:15:00Z');assert.equal(await claim(),null);
 }finally{await db.close();}
});
