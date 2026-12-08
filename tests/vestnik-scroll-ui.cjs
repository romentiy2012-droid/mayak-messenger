// Длинная карточка в истории: опрос, жест чтения, viewport и парусник.
// Изолированное облако; реальная переписка/подписки не используются.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium,webkit,expect}=require('@playwright/test');
const root=path.resolve(__dirname,'..');
const engines=process.env.MAYAK_TEST_WEBKIT?[['webkit',webkit]]:[['chrome',chromium]];
async function fixture(engine){
 const mock=`const user={id:'00000000-0000-4000-8000-000000000001',name:'Тестовый владелец',owner:true,last_read:100};
 const messages=Array.from({length:65},(_,i)=>({id:i+1,rev:i+1,user_id:i===49?null:user.id,name:i===49?'Утренний вестник':user.name,text:i===49?'👋 Доброе утро!\\n🌡️ Станция: −5 °C. 💧 Влажность: 83%.\\n'+('❗ Важное объявление. Работы до 18:00.\\n'.repeat(22))+'https://example.org/official/announcement/'+('long-address-'.repeat(25)):'Сообщение '+(i+1),kind:'text',file_meta:i===49?{bot:'vestnik'}:{},created:new Date().toISOString(),reactions:{}}));
 window.testEvents=0;window.MayakCloud={api:async p=>{if(p==='session')return {user,room:'Тестовый круг'};if(p.startsWith('events')){testEvents++;return {people:[user],messages,reads:[],direct_full:true};}return {};},watch(){},stop(){}};`;
 const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
 const server=http.createServer((req,res)=>{
  const n=decodeURIComponent(new URL(req.url,'http://localhost').pathname).slice(1)||'index.html',p=path.resolve(root,n);
  if(!p.startsWith(root+path.sep)||!mime[path.extname(p)]||!fs.existsSync(p)){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(p)],'Cache-Control':'no-store'});res.end(n==='cloud.js'?mock:fs.readFileSync(p));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await engine.launch(engine===chromium?{channel:'chrome',headless:true}:{headless:true});
 return {browser,url:'http://127.0.0.1:'+server.address().port,close:async()=>{await browser.close();await new Promise(r=>server.close(r));}};
}
for(const [name,engine] of engines){
 test(name+': long bulletin keeps geometry and reading position through polling, reactions and boat frames',{timeout:45000},async()=>{
  const f=await fixture(engine);try{
   for(const {width,touch} of [{width:320,touch:true},{width:390,touch:true},{width:390,touch:false},{width:1024,touch:false}]){
    const ctx=await f.browser.newContext({viewport:{width,height:844},isMobile:touch,hasTouch:touch,serviceWorkers:'block'});
    await ctx.addInitScript(()=>localStorage.setItem('mayak.push.off','1'));let external=0;await ctx.route('**/*',r=>{if(new URL(r.request().url()).hostname==='127.0.0.1')return r.continue();external++;return r.abort();});
    const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(f.url);await expect(page.locator('.boat-layer')).toHaveCount(1);
    const result=await page.evaluate(async()=>{
     const {state}=await import('/js/core.js'),{renderMessages,mergeMessages}=await import('/js/messages.js'),{poll}=await import('/js/session.js'),{adjustViewport}=await import('/js/viewport.js');
     const scroll=document.getElementById('messages-scroll'),row=document.querySelector('[data-id="50"]'),bubble=row.querySelector('.message-bubble');
     scroll.scrollTop+=row.getBoundingClientRect().top-scroll.getBoundingClientRect().top+200;
     const frames=[],sample=()=>{const r=bubble.getBoundingClientRect();frames.push({top:scroll.scrollTop,width:r.width,height:r.height,scrollHeight:scroll.scrollHeight});};
     const before=scroll.scrollTop;
     for(let i=0;i<24;i++){
      renderMessages('changed');adjustViewport();if(i%6===0)await poll();
      if(i===8)document.documentElement.dataset.theme='dark';
      if(i===16)document.documentElement.dataset.skin='terminal';
      await new Promise(r=>setTimeout(r,80));sample();
     }
     const m=state.messages.find(m=>m.id===50);mergeMessages([{...m,rev:1000,reactions:{test:'👍'}}],'changed');
     await new Promise(r=>setTimeout(r,100));
     const after=scroll.scrollTop,oneBoat=document.querySelectorAll('.boat-layer').length;
     const alert={...m,id:66,rev:1001,name:'Важное объявление',file_meta:{bot:'vestnik',mode:'alert'}};mergeMessages([alert],'new');
     return {before,after,frames,oneBoat,afterAlert:scroll.scrollTop,alertWidth:document.querySelector('[data-id="66"] .message-bubble').getBoundingClientRect().width,overflow:document.documentElement.scrollWidth>innerWidth||scroll.scrollWidth>scroll.clientWidth+1,events:window.testEvents};
    });
    assert.ok(result.frames.every(x=>Math.abs(x.top-result.before)<1),JSON.stringify(result));
    assert.ok(result.frames.every(x=>Math.abs(x.width-result.frames[0].width)<1),JSON.stringify(result));
    assert.ok(result.frames[0].width>width*.45,JSON.stringify(result));
    assert.ok(Math.abs(result.after-result.before)<1);assert.ok(Math.abs(result.afterAlert-result.before)<1);
    assert.equal(result.oneBoat,1);assert.equal(result.overflow,false);assert.ok(result.events>=5);assert.equal(external,0);assert.deepEqual(errors,[]);
    await ctx.close();
   }
  }finally{await f.close();}
 });
 test(name+': unchanged visualViewport events preserve manual scroll, height changes follow keyboard once',{timeout:25000},async()=>{
  const f=await fixture(engine);try{
   const ctx=await f.browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});await ctx.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());await ctx.addInitScript(()=>localStorage.setItem('mayak.push.off','1'));
   const page=await ctx.newPage();await page.goto(f.url);await expect(page.locator('.boat-layer')).toHaveCount(1);
   const result=await page.evaluate(async()=>{
    const {adjustViewport}=await import('/js/viewport.js'),s=document.getElementById('messages-scroll');adjustViewport();
    s.scrollTop=s.scrollHeight-s.clientHeight-45;const before=s.scrollTop;
    let styleWrites=0;const observer=new MutationObserver(records=>styleWrites+=records.length);observer.observe(document.documentElement,{attributes:true,attributeFilter:['style']});
    for(let i=0;i<12;i++)visualViewport.dispatchEvent(new Event('scroll'));
    await new Promise(r=>requestAnimationFrame(r));observer.disconnect();const after=s.scrollTop;
    let resets=0;const original=window.scrollTo;window.scrollTo=()=>resets++;
    Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>18});adjustViewport();adjustViewport();
    const afterOffset=s.scrollTop;delete visualViewport.offsetTop;window.scrollTo=original;adjustViewport();
    s.scrollTop=s.scrollHeight;Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>500});adjustViewport();
    const keyboardGap=s.scrollHeight-s.scrollTop-s.clientHeight;delete visualViewport.height;adjustViewport();
    return {before,after,afterOffset,styleWrites,resets,keyboardGap};
   });
   assert.ok(Math.abs(result.before-result.after)<1,JSON.stringify(result));assert.equal(result.styleWrites,0,JSON.stringify(result));
   assert.ok(Math.abs(result.before-result.afterOffset)<1,JSON.stringify(result));assert.equal(result.resets,0);assert.ok(Math.abs(result.keyboardGap)<1);
  }finally{await f.close();}
 });
}
