const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium,webkit,expect}=require('@playwright/test');
const root=path.resolve(__dirname,'..'),UID='00000000-0000-4000-8000-000000000001';
const KEY='mayak.battle.computer:/:'+UID;
const mock=`(()=>{const user={id:'${UID}',name:'Роман',owner:true,last_read:0};window.soloProbe={calls:[]};window.MayakCloud={async api(path,options={}){soloProbe.calls.push(path);if(path==='session')return {user,room:'Наш круг'};if(path.startsWith('events'))return {people:[user],messages:[],reads:[],direct_full:true};if(path==='battle')return {games:[],live:[],ranking:[]};return {};},watch(){},stop(){}};})();`;
async function fixture(engine='chrome',options={}){
 const server=http.createServer((req,res)=>{const n=decodeURIComponent(new URL(req.url,'http://localhost').pathname).slice(1)||'index.html',p=path.resolve(root,n),mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
  if(!p.startsWith(root+path.sep)||!mime[path.extname(p)]||!fs.existsSync(p)){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(p)],'Cache-Control':'no-store'});res.end(n==='cloud.js'?mock:fs.readFileSync(p));
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch({channel:'chrome',headless:true}));
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await context.addInitScript(options=>{localStorage.setItem('mayak.push.off','1');localStorage.setItem('mayak.skin','classic');if(options.deny){const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.includes('battle.computer:'))throw new DOMException('Denied','QuotaExceededError');return set.call(this,k,v);};}},options);
 await context.route('https://**',r=>r.abort());const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.emulateMedia({reducedMotion:'reduce'});await page.goto('http://127.0.0.1:'+server.address().port);await expect(page.locator('#chat')).toBeVisible();
 return {page,context,errors,close:async()=>{await browser.close();await new Promise(r=>server.close(r));}};
}
async function open(page){await page.locator('#battle-open').tap();await expect(page.getByRole('heading',{name:'Сыграть одному'})).toBeVisible();}
async function start(page){await open(page);await page.getByRole('button',{name:'Играть с компьютером',exact:true}).tap();await page.getByRole('button',{name:'Случайно',exact:true}).tap();await page.getByRole('button',{name:'В бой!',exact:true}).tap();await expect(page.locator('#battle-stick')).toBeVisible();}
async function saved(page){return page.evaluate(key=>JSON.parse(localStorage.getItem(key)),KEY);}
async function shoot(page,cell,count){await page.locator(`.battle-cell[data-cell="${cell}"]`).tap();await page.locator('#battle-fire').tap();await expect(page.locator('.battle-cell.hit')).toHaveCount(count);}
test('solo UI: real game, hidden partial hull, whole sunk hull, 20 fleet ships, red cross, resume and device layouts',{timeout:60000},async()=>{
 const f=await fixture();try{const p=f.page;await start(p);let g=await saved(p);const ship=g.computer_fleet[0];
  await expect(p.locator('.battle-fleet-ship')).toHaveCount(20);await expect(p.locator('.battle-ship-slot')).toHaveCount(0);
  await shoot(p,ship[0],1);await expect(p.locator('.battle-ship-slot')).toHaveCount(0);await expect(p.locator('.battle-fleet-ship.is-sunk')).toHaveCount(0);
  for(let i=1;i<ship.length;i++)await shoot(p,ship[i],i+1);
  await expect(p.locator('.battle-ship-slot.is-sunk')).toHaveCount(1);await expect(p.locator('.battle-ship-slot.is-sunk')).toHaveAttribute('data-length','4');await expect(p.locator('.battle-fleet-ship.is-sunk')).toHaveCount(1);
  await shoot(p,g.computer_fleet[1][0],5);await expect(p.locator('.battle-ship-slot.is-sunk')).toHaveCount(1);
  assert.ok(await p.locator('.battle-fire-texture').first().evaluate(e=>getComputedStyle(e).backgroundImage.includes('battle-fire.webp')));
  for(const [width,height]of [[390,844],[320,568],[1024,900]]){await p.setViewportSize({width,height});assert.ok(await p.locator('#battle-screen').evaluate(e=>e.scrollWidth<=e.clientWidth+1));await p.screenshot({path:`test-results/battle-2.27.0-solo-${width}.png`,fullPage:true});}
  await p.setViewportSize({width:390,height:844});await p.getByRole('button',{name:'Мой флот',exact:true}).tap();await expect(p.locator('.battle-ship-slot')).toHaveCount(10);await expect(p.locator('#battle-fire')).toBeDisabled();
  await p.locator('#battle-back').tap();await p.reload();await expect(p.locator('#chat')).toBeVisible();await open(p);await p.getByRole('button',{name:'Продолжить с компьютером'}).tap();await expect(p.locator('.battle-cell.hit')).toHaveCount(5);
  const calls=await p.evaluate(()=>soloProbe.calls.filter(c=>c==='battle').length);await f.context.setOffline(true);await shoot(p,g.computer_fleet[1][1],6);assert.equal(await p.evaluate(()=>soloProbe.calls.filter(c=>c==='battle').length),calls);
  assert.deepEqual(f.errors,[]);
 }finally{await f.close();}
});
test('solo UI: computer turn is persisted, stops when closed, resumes; surrender/rematch and account isolation',{timeout:60000},async()=>{
 const f=await fixture();try{const p=f.page;await start(p);const g=await saved(p),water=Array.from({length:100},(_,i)=>i).find(c=>!g.computer_fleet.flat().includes(c));
  await p.locator(`.battle-cell[data-cell="${water}"]`).tap();await p.locator('#battle-fire').tap();await expect(p.locator('.battle-cell.miss')).toHaveCount(1);await p.locator('#battle-back').tap();const before=(await saved(p)).shots.length;await p.waitForTimeout(1400);assert.equal((await saved(p)).shots.length,before);
  await open(p);await p.getByRole('button',{name:'Продолжить с компьютером'}).tap();await p.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).shots.some(s=>s.actor==='computer'),KEY);
  await expect(p.locator('#battle-fire')).toBeEnabled({timeout:30000});await p.getByRole('button',{name:'Сдаться…'}).tap();await p.getByRole('button',{name:'Да, завершить'}).tap();await expect(p.locator('.battle-result')).toBeVisible();
  await p.getByRole('button',{name:'Реванш',exact:true}).tap();await expect(p.getByRole('button',{name:'Случайно',exact:true})).toBeVisible();assert.notEqual((await saved(p)).id,g.id);assert.equal((await saved(p)).shots.length,0);
  await p.evaluate(async()=>{const {state}=await import('/js/core.js');state.user={id:'another-user',name:'Другой'};document.dispatchEvent(new Event('mayak-context-changed'));});await expect(p.locator('#battle-screen')).toBeHidden();await open(p);await expect(p.getByRole('button',{name:'Играть с компьютером',exact:true})).toBeVisible();await expect(p.getByRole('button',{name:'Продолжить с компьютером'})).toHaveCount(0);
  assert.deepEqual(f.errors,[]);
 }finally{await f.close();}
});
test('solo UI: unavailable storage is explicit and game remains playable in memory',{timeout:30000},async()=>{
 const f=await fixture('chrome',{deny:true});try{await start(f.page);await expect(f.page.locator('.battle-solo-note')).toContainText('хранилище недоступно');assert.equal(await saved(f.page),null);assert.deepEqual(f.errors,[]);}finally{await f.close();}
});
test('solo UI WebKit: fleet art, transparent VFX, turn and narrow layout',{timeout:45000},async()=>{
 const f=await fixture('webkit');try{const p=f.page;await start(p);const g=await saved(p);await shoot(p,g.computer_fleet[0][0],1);await expect(p.locator('.battle-ship-slot')).toHaveCount(0);await p.getByRole('button',{name:'Мой флот',exact:true}).tap();await expect(p.locator('.battle-ship-slot')).toHaveCount(10);await p.setViewportSize({width:320,height:568});assert.ok(await p.locator('#battle-screen').evaluate(e=>e.scrollWidth<=e.clientWidth+1));await p.screenshot({path:'test-results/battle-2.27.0-webkit.png'});assert.deepEqual(f.errors,[]);}finally{await f.close();}
});
