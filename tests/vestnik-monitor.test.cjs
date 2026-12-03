const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./vestnik-helper.cjs');
const lib=load('lib'),edge=load(),now=new Date('2026-12-06T08:05:00Z'); // Sunday, 12:05 Astrakhan
const quote='Аварийно отключена вода по улице 1-я Котельная, дом 4. Ведутся ремонтные работы.';
const doc={id:'water:one',url:'https://www.astrvodokanal.ru/infusions/blog/blog.php',title:'Аварийное отключение воды',body:quote,published:now.toISOString(),primary:true,score:3,source:'Астрводоканал'};
test('monitor candidates: unchanged ignored, new recent admitted, stale excluded, old document update admitted',async()=>{
 const old={...doc,id:'old',published:'2026-11-01T08:00:00Z'};
 let result=await lib.monitorCandidates([doc,old],[],now);assert.deepEqual(Array.from(result.documents,d=>d.id),[doc.id]);
 result=await lib.monitorCandidates([doc,old],result.fingerprints,now);assert.equal(result.documents.length,0);
 result=await lib.monitorCandidates([doc,{...old,body:quote+' Движение восстановлено.'}],result.fingerprints,now);
 assert.deepEqual(Array.from(result.documents,d=>d.id),['old']);
});
test('notice history: exact and cross-source quotes deduplicated; substantive update references a known event',async()=>{
 const item={doc,quote,category:'вода',update_of:''};
 const first=await lib.noticeRecords([item],[]);assert.equal(first.length,1);
 assert.equal((await lib.noticeRecords([item],first)).length,0);
 assert.equal((await lib.noticeRecords([{...item,doc:{...doc,id:'different-source',url:'https://www.astrgorod.ru/x'}}],first)).length,0);
 assert.equal((await lib.noticeRecords([{...item,quote:quote.slice(0,-1)}],first)).length,0); // unchanged document
 const restored='Водоснабжение по улице 1-я Котельная, дом 4 восстановлено после ремонта.';
 const updates=await lib.noticeRecords([{...item,doc:{...doc,body:restored},quote:restored,update_of:first[0].event_key}],first);
 assert.equal(updates.length,1);assert.equal(updates[0].event_key,first[0].event_key);
 assert.match(lib.renderAlerts(updates,now),/Обновление · Вода/);assert.equal(lib.renderAlerts([],now),null);
 await assert.rejects(lib.noticeRecords([{...item,update_of:'invented'}],first));
 await assert.rejects(lib.noticeRecords([{...item,category:'мероприятие'}],[]));
});
test('hourly expiry guard uses UTC+4, rejects ended schedules, old plans and stale traffic, allows overnight and next day',()=>{
 const make=(title,quote,published='2026-12-03T02:00:00Z')=>({doc:{title,published},quote});
 const evening=new Date('2026-12-03T15:52:00Z'); // 19:52 locally, not 15:52
 const outage=make('Плановые отключения на 03.12.2026','С 09:00 до 18:00: ул. Адмирала Нахимова, 113.');
 assert.equal(lib.currentNotice(outage,evening),false);
 assert.equal(lib.currentNotice(outage,new Date('2026-12-03T13:59:00Z')),true);
 assert.equal(lib.currentNotice(outage,new Date('2026-12-03T14:00:00Z')),false);
 assert.equal(lib.currentNotice(make('Плановые отключения на 04.12.2026',outage.quote),evening),true);
 assert.equal(lib.currentNotice(make('Плановые отключения на 05.12.2026',outage.quote),evening),false);
 assert.equal(lib.currentNotice(make('Плановые отключения на 02.12.2026','Отключение воды по ул. 1-я Котельная.'),evening),false);
 assert.equal(lib.currentNotice(make('Работы на 03.12.2026','С 23:00 до 02:00: ограничено движение по мосту.'),new Date('2026-12-03T21:00:00Z')),true);
 assert.equal(lib.currentNotice(make('Большая пробка на мосту','Движение затруднено на Старом мосту.', '2026-12-03T13:00:00Z'),evening),false);
});
function fixture({unchanged=false,editorFail=false,allSourcesFail=false,items,history=[]}={}){
 const calls=[],results=[];let sourceDocs;
 const html=`<div><h2>Аварийное отключение воды</h2><span class="display-block">Опубликовано 06.12.2026</span><div class="m-t-20">${quote}</div></div>`;
 sourceDocs=lib.parseSource(lib.SOURCES.find(s=>s.id==='water'),html,now);
 const fetcher=async(url,o={})=>{
  calls.push({url,body:o.body});
  if(url.endsWith('_monitor_claim'))return Response.json({slot:'2026-12-06T08:00:00Z',day:'2026-12-06',lease:'lease',documents:[],history,
   area:{streets:[{name:'1-я Котельная улица',partial:false}],houses:{'1-я Котельная улица':{inside:['4'],outside:[]}}},
   seen:unchanged?[{id:sourceDocs[0].id,fingerprint:await lib.fingerprint(sourceDocs[0])}]:[]});
  if(url.endsWith('_monitor_finish')){results.push(JSON.parse(o.body).p_result);return Response.json(true);}
  if(url.includes('astrvodokanal')&&!allSourcesFail)return new Response(html);
  if(url.includes('generativelanguage')){
   if(editorFail)throw Error('offline');
   return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({items:items??[{id:sourceDocs[0].id,quote,category:'вода',update_of:''}]})}]}}]});
  }
  throw Error('source offline');
 };
 const env={SB_REGION:'eu-west-3',SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only',GEMINI_API_KEY:'editor-only'};
 const handle=(body={mode:'monitor'})=>edge.handle(new Request('https://example.supabase.co/functions/v1/vestnik',{method:'POST',headers:{'x-vestnik-token':'a'.repeat(64)},body:JSON.stringify(body)}),{clock:()=>now,fetcher,env:k=>env[k]});
 return {handle,calls,results};
}
test('hourly edge works on a weekend, never fetches forecast/calendar, sends only grounded local alerts',async()=>{
 const f=fixture();assert.equal((await f.handle()).status,200);assert.equal(f.results[0].selected.length,1);
 assert.equal(f.calls.some(c=>/isdayoff|open-meteo/.test(c.url)),false);
 const request=JSON.parse(f.calls.find(c=>c.url.includes('generativelanguage')).body);
 assert.match(request.systemInstruction.parts[0].text,/СЕГОДНЯ|срочн/i);
 assert.match(request.systemInstruction.parts[0].text,/старше часа/);
 assert.match(request.systemInstruction.parts[0].text,/Повторы запрещены/);
 assert.match(request.systemInstruction.parts[0].text,/2026-12-06 12:05:00/);
 assert.ok(JSON.parse(request.contents[0].parts[0].text).candidate_ids.length);
 assert.doesNotMatch(JSON.stringify(f.results),/server-only|editor-only/);
});
test('hourly edge: quiet scans avoid AI, empty selections stay quiet, failures do not mark sources seen',async()=>{
 let f=fixture({unchanged:true});assert.equal((await f.handle()).status,200);assert.equal(f.results[0].selected.length,0);assert.equal(f.results[0].text,null);
 assert.equal(f.calls.some(c=>c.url.includes('generativelanguage')),false);
 f=fixture({items:[]});await f.handle();assert.equal(f.results[0].text,null);
 for(const patch of [{editorFail:true},{allSourcesFail:true},{items:[{id:'invented',quote,category:'вода',update_of:''}]}]){
  f=fixture(patch);assert.equal((await f.handle()).status,503);assert.equal(f.results[0].state,'failed');assert.equal(f.results[0].fingerprints,undefined);
 }
 f=fixture();assert.equal((await f.handle({mode:'arbitrary'})).status,400);assert.equal(f.calls.length,0);
});
