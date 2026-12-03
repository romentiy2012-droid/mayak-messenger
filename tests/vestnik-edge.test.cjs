const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./vestnik-helper.cjs');
const edge=load(),now=new Date('2026-12-04T03:57:00Z'),day='2026-12-04',token='a'.repeat(64);
function fixture(patch={}){
 const calls=[],results=[];const env={SB_REGION:'eu-west-3',SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only',...patch.env};
 const days=Array(365).fill('0').join('');
 const fetcher=async(url,o={})=>{
  calls.push({url,headers:o.headers,body:o.body});
  if(url.endsWith('_claim')){if(patch.reject)return Response.json({}, {status:403});return Response.json({day,lease:'00000000-0000-4000-8000-000000000001',latitude:46.3479,longitude:48.0336,calendar:patch.cached});}
  if(url.endsWith('_finish')){results.push(JSON.parse(o.body).p_result);return Response.json(true);}
  if(url.includes('isdayoff')){if(patch.calendarFail)throw Error('offline');return new Response(patch.days??days);}
  if(url.includes('generativelanguage'))throw Error('Editor offline');
  if(url.includes('open-meteo'))return Response.json({daily:{time:[day],temperature_2m_max:[1],precipitation_probability_max:[10],wind_speed_10m_max:[3]}});
  throw Error('source offline');
 };
 const handle=(body={},key=token)=>edge.handle(new Request('https://example.supabase.co/functions/v1/vestnik',{method:'POST',headers:{'x-vestnik-token':key},body:JSON.stringify(body)}),{env:k=>env[k],clock:()=>now,fetcher});
 return {handle,calls,results};
}
test('edge authenticates before collecting, pins region and hides credentials',async()=>{
 let f=fixture();assert.equal((await f.handle({},'')).status,401);assert.equal(f.calls.length,0);
 f=fixture({env:{SB_REGION:'us-east-1'}});assert.equal((await f.handle()).status,503);assert.equal(f.calls.length,0);
 f=fixture({reject:true});assert.equal((await f.handle()).status,401);assert.equal(f.calls.length,1);
 f=fixture();const r=await f.handle({preview:true}),body=await r.text();assert.equal(r.status,200);assert.doesNotMatch(body,/server-only|aaaaaa/);assert.equal(f.results[0].state,'ready');assert.equal(f.results[0].editor_mode,'fallback');assert.doesNotMatch(f.results[0].text,/не найдено/);
 for(const c of f.calls.filter(c=>!c.url.includes('example.supabase.co')))assert.equal(c.headers?.apikey,undefined);
});
test('calendar failures fail closed; cached year is accepted only when recent and matching',async()=>{
 let f=fixture({calendarFail:true});await f.handle();assert.equal(f.results[0].state,'failed');assert.equal(f.calls.filter(c=>c.url.includes('open-meteo')).length,0);
 f=fixture({days:'1'.repeat(365)});await f.handle();assert.equal(f.results[0].state,'skipped');
 f=fixture({calendarFail:true,cached:{year:2026,days:'0'.repeat(365),refreshed_at:'2026-12-01T04:00:00Z'}});await f.handle();assert.equal(f.results[0].calendar_from,'cached');
 f=fixture({calendarFail:true,cached:{year:2026,days:'0'.repeat(365),refreshed_at:'2026-10-01T04:00:00Z'}});await f.handle();assert.equal(f.results[0].state,'failed');
});
test('source redirects cannot escape allowlist; streamed bodies and request bodies are bounded',async()=>{
 let cancelled=false;
 const fetcher=async()=>new Response(new ReadableStream({pull(c){c.enqueue(new Uint8Array(100));},cancel(){cancelled=true;}}));
 await assert.rejects(edge.fetchSource('https://www.astrgorod.ru/x',fetcher,150));assert.equal(cancelled,true);
 let calls=0;await assert.rejects(edge.fetchSource('https://www.astrgorod.ru/x',async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://evil.example/x'}});}));assert.equal(calls,1);
 const f=fixture();const r=await f.handle({preview:true,junk:'x'.repeat(2000)});assert.equal(r.status,413);assert.equal(f.calls.length,0);
});
