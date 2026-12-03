const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {chromium,expect}=require('@playwright/test'),lib=require('./vestnik-helper.cjs')('lib');
test('ordinary chat renders null-author bulletin, safe links and unread at 320/390/1024 without accessing production',async()=>{
 const root=path.resolve(__dirname,'..'),uid='00000000-0000-4000-8000-000000000001';
 const now=new Date('2026-12-03T03:57:00Z');
 const message=lib.renderBulletin({day:'2026-12-03',station:{valid:true,measured_at:now.toISOString(),temperature:-2,humidity:78},items:[{category:'вода',quote:'По ул. 1-я Котельная ограничена подача воды до окончания работ.',doc:{primary:true,url:'https://www.astrvodokanal.ru/infusions/blog/blog.php'}}],health:lib.SOURCES.map(s=>({...s,ok:true})),editorMode:'ai',now});
 const mock=`(()=>{const user={id:'${uid}',name:'Тестовый участник',owner:true,last_read:0};window.vestnikCalls=[];window.MayakCloud={async api(p){vestnikCalls.push(p);if(p==='session')return {user,room:'Наш круг'};if(p.startsWith('events'))return {people:[{...user,last_seen:new Date().toISOString()}],messages:[{id:1,rev:1,user_id:null,name:'Утренний вестник',text:${JSON.stringify(message)},kind:'text',file_meta:{bot:'vestnik'},created:new Date().toISOString(),reactions:{},peer_a:null,peer_b:null}],reads:[],direct_full:true};return {};},watch(){},stop(){}}})();`;
 const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
 const server=http.createServer((req,res)=>{const n=decodeURIComponent(new URL(req.url,'http://localhost').pathname).slice(1)||'index.html',p=path.resolve(root,n);if(!p.startsWith(root+path.sep)||!types[path.extname(p)]||!fs.existsSync(p)){res.writeHead(404).end();return;}res.writeHead(200,{'Content-Type':types[path.extname(p)]});res.end(n==='cloud.js'?mock:fs.readFileSync(p));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});const errors=[];
  for(const width of [320,390,1024]){
   const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
   await context.addInitScript(()=>localStorage.setItem('mayak.push.off','1'));
   let external=0;await context.route('https://**',route=>{external++;return route.abort();});
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port);await expect(page.locator('#chat')).toBeVisible();
   const row=page.locator('.message-row[data-id="1"]');await expect(row.locator('.message-author')).toHaveText('Утренний вестник');
   await expect(row).toContainText('1-я Котельная');assert.equal(await row.locator('a').count(),1);
   assert.equal(await row.locator('a').first().getAttribute('rel'),'noreferrer noopener');
   assert.ok(await row.evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));
   await expect(row.locator('.boat-layer')).toHaveCount(1);
   await row.scrollIntoViewIfNeeded();
   const geometry=await row.evaluate(e=>{const b=e.querySelector('.message-bubble').getBoundingClientRect(),t=e.querySelector('.message-text').getBoundingClientRect(),s=e.querySelector('.boat-body').getBoundingClientRect();return {textTop:t.top,boatBottom:s.bottom,bubbleTop:b.top,overflow:document.documentElement.scrollWidth>innerWidth};});
   assert.ok(geometry.boatBottom<geometry.textTop,JSON.stringify(geometry));assert.equal(geometry.overflow,false);
   if(width===390){
    const start=await row.locator('.boat-layer').getAttribute('data-x');
    await page.waitForTimeout(1400);assert.notEqual(await row.locator('.boat-layer').getAttribute('data-x'),start);
    await page.emulateMedia({reducedMotion:'reduce'});await expect(row.locator('.boat-layer')).toHaveAttribute('data-phase','reduced-static');
   }
   assert.equal(await page.evaluate(()=>vestnikCalls.some(p=>/post|send|invite/.test(p))),false);assert.equal(external,0);
   if(width===390)await page.screenshot({path:'test-results/vestnik-ui-390.png',fullPage:false});
   await context.close();
  }
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
});
