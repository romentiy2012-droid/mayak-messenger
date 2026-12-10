const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium,expect}=require('@playwright/test'),{database,IDS}=require('./battle-db.cjs');
const root=path.resolve(__dirname,'..'),[A,B,C]=IDS;
const names=['Роман Тест','Екатерина Тест','Третий Тест'];
function cloud(uid){return `(()=>{const uid='${uid}',people=${JSON.stringify(IDS.slice(0,3).map((id,i)=>({id,name:names[i],online:true,last_seen:new Date().toISOString()})))};const user={...people.find(p=>p.id===uid),owner:true,last_read:0};window.battleTest={offline:false,reads:0,calls:[],dropShot:false};window.MayakCloud={async api(path,options={}){battleTest.calls.push(path);if(path==='session')return {user,room:'Наш круг'};if(path.startsWith('events'))return {people,messages:Array.from({length:25},(_,i)=>({id:i+1,rev:i+1,user_id:uid,name:user.name,text:'Тестовая строка '+i,kind:'text',created:new Date().toISOString(),reactions:{}})),reads:[],direct_full:true};if(path==='read'){battleTest.reads++;return {};}if(path==='battle'){if(battleTest.offline)throw Error('offline');const r=await fetch('/_battle',{method:'POST',headers:{'Content-Type':'application/json','X-Test-User':uid},body:options.body});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.error),{status:r.status});if(battleTest.dropShot&&JSON.parse(options.body).action==='shoot'){battleTest.dropShot=false;throw Error('response lost');}return d;}return {};},watch(){},stop(){}};})();`;}
async function fixture(){
 const store=await database(),errors=[];
 const server=http.createServer(async(req,res)=>{try{
  if(req.url==='/_battle'){let body='';for await(const c of req)body+=c;const p=JSON.parse(body);try{const data=await store.call(req.headers['x-test-user'],p.action,p.id||null,p.data||{});res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(data));}catch(e){res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:e.message}));}return;}
  const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'},n=decodeURIComponent(new URL(req.url,'http://localhost').pathname).slice(1)||'index.html',p=path.resolve(root,n);
  if(!p.startsWith(root+path.sep)||!types[path.extname(p)]||!fs.existsSync(p)){res.writeHead(404).end();return;}
  const uid=/testuid=([^;]+)/.exec(req.headers.cookie||'')?.[1]||A;res.writeHead(200,{'Content-Type':types[path.extname(p)],'Cache-Control':'no-store'});res.end(n==='cloud.js'?cloud(uid):fs.readFileSync(p));
 }catch(e){errors.push(e.message);res.writeHead(500).end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({channel:'chrome',headless:true});
 async function player(id){const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});await context.addCookies([{name:'testuid',value:id,url:origin}]);await context.addInitScript(()=>localStorage.setItem('mayak.push.off','1'));await context.route('https://**',r=>r.abort());const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await expect(page.locator('#chat')).toBeVisible();return page;}
 return {a:await player(A),b:await player(B),c:await player(C),store,errors,close:async()=>{await browser.close();await new Promise(r=>server.close(r));await store.db.close();}};
}
async function open(page){await page.locator('#battle-open').tap();await expect(page.getByRole('heading',{name:'Вызвать товарища'})).toBeVisible();}
async function start(f){
 await open(f.a);await f.a.locator('.battle-person').filter({hasText:'Екатерина Тест'}).getByRole('button',{name:'Вызвать',exact:true}).tap();
 await expect(f.a.locator('#battle-content')).toContainText('Вызов отправлен');
 await f.b.bringToFront();await expect(f.b.locator('#battle-pins')).toContainText('Роман Тест вызывает тебя',{timeout:10000});await f.b.locator('#battle-pins').getByRole('button',{name:'Ответить'}).tap();await f.b.getByRole('button',{name:'Принять',exact:true}).tap();
 for(const page of [f.a,f.b]){await expect(page.getByRole('button',{name:'Случайно',exact:true})).toBeVisible();await page.getByRole('button',{name:'Случайно',exact:true}).tap();await page.getByRole('button',{name:'В бой!',exact:true}).tap();}
 for(const page of [f.a,f.b])await expect(page.locator('#battle-stick')).toBeVisible();
 const g=(await f.store.call(A,'lobby')).games.find(g=>g.status==='active');return g;
}
test('battle UI: two players invite, place, shoot by stick, torpedo, fire, own fleet, public pin and reconnect',{timeout:90000},async()=>{
 const f=await fixture();try{
  await f.a.locator('#message-input').fill('Не потерять черновик');const g=await start(f);
  const shooter=g.turn===A?f.a:f.b,uid=g.turn,target=await f.store.call(uid,'get',g.id),enemy=await f.store.call(uid===A?B:A,'get',g.id),cell=enemy.fleet[0][0];
  await f.c.bringToFront();await expect(f.c.locator('#battle-pins')).toContainText('сейчас сражаются',{timeout:9000});await shooter.bringToFront();
  assert.equal(await shooter.locator('.battle-cell.ship').count(),0);const reads=await shooter.evaluate(()=>battleTest.reads);await shooter.evaluate(async()=>{(await import('/js/messages.js')).markRead();});assert.equal(await shooter.evaluate(()=>battleTest.reads),reads);
  await shooter.locator(`.battle-cell[data-cell="${cell}"]`).tap();const at=await shooter.locator('#battle-aim-read').textContent();
  await shooter.locator('#battle-stick').focus();await shooter.keyboard.press('ArrowRight');await shooter.keyboard.press('ArrowLeft');
  if(cell%10!==9)assert.equal(await shooter.locator('#battle-aim-read').textContent(),at);
  await shooter.locator(`.battle-cell[data-cell="${cell}"]`).tap();await shooter.locator('#battle-fire').tap();await expect(shooter.locator('.battle-torpedo')).toBeVisible();await expect(shooter.locator('.battle-cell.hit')).toHaveCount(1);await expect(shooter.locator('.battle-flame')).toHaveCount(1);await expect(shooter.locator('#battle-fire')).toBeDisabled();
  await shooter.getByRole('button',{name:'Мой флот',exact:true}).tap();await expect(shooter.locator('.battle-cell.ship')).toHaveCount(20);await expect(shooter.locator('#battle-fire')).toBeDisabled();await shooter.getByRole('button',{name:'Поле врага',exact:true}).tap();
  const stick=await shooter.locator('#battle-stick').boundingBox(),prior=await shooter.locator('#battle-aim-read').textContent();await shooter.mouse.move(stick.x+stick.width/2,stick.y+stick.height/2);await shooter.mouse.down();await shooter.mouse.move(stick.x+stick.width*.85,stick.y+stick.height/2);await shooter.waitForTimeout(500);await shooter.mouse.up();assert.ok(await shooter.locator('#battle-aim-read').textContent());
  await shooter.locator('#battle-sound').tap();await expect(shooter.locator('#battle-sound')).toHaveAttribute('aria-pressed','false');
  const nextCell=enemy.fleet[0][1];await shooter.locator(`.battle-cell[data-cell="${nextCell}"]`).tap();await shooter.evaluate(()=>battleTest.dropShot=true);await shooter.locator('#battle-fire').tap();await expect(shooter.locator('#battle-error')).toContainText('Ответ на выстрел не получен');await expect(shooter.locator('.battle-cell.hit')).toHaveCount(2,{timeout:8000});assert.equal((await f.store.call(uid,'get',g.id)).shots.length,2);
  await shooter.evaluate(()=>battleTest.offline=true);await shooter.waitForTimeout(2700);await expect(shooter.locator('#battle-error')).toContainText('Нет связи');await shooter.evaluate(()=>{battleTest.offline=false;window.dispatchEvent(new Event('online'));});await expect(shooter.locator('#battle-error')).toBeHidden();
  await shooter.locator('#battle-back').tap();await expect(shooter.locator('#battle-screen')).toBeHidden();if(shooter===f.a)await expect(shooter.locator('#message-input')).toHaveValue('Не потерять черновик');
  await shooter.locator('#battle-open').tap();await shooter.locator('.battle-game-row').getByRole('button',{name:'Открыть'}).tap();await expect(shooter.locator('.battle-cell.hit')).toHaveCount(2);
  for(const next of enemy.fleet[0].slice(2)){await shooter.locator(`.battle-cell[data-cell="${next}"]`).tap();await shooter.locator('#battle-fire').tap();await expect(shooter.locator('.battle-cell.hit')).toHaveCount(enemy.fleet[0].indexOf(next)+1);}
  await expect(shooter.locator('.battle-cell.sunk')).toHaveCount(4);await expect(shooter.locator('.battle-flame')).toHaveCount(4);await expect(shooter.locator('.battle-ship-slot.is-sunk')).toHaveCount(1);await expect(shooter.locator('.battle-fleet-ship.is-sunk')).toHaveCount(1);
  await shooter.screenshot({path:'test-results/battle-2.27.0-combat.png'});
  const water=Array.from({length:100},(_,i)=>i).find(c=>!enemy.fleet.flat().includes(c));await shooter.locator(`.battle-cell[data-cell="${water}"]`).tap();await shooter.locator('#battle-fire').tap();await expect(shooter.locator('.battle-impact.splash')).toBeVisible();await expect(shooter.locator('.battle-cell.miss')).toHaveCount(1);await expect(shooter.locator('#battle-fire')).toBeDisabled();
  await shooter.getByRole('button',{name:'Сдаться…'}).tap();await shooter.getByRole('button',{name:'Да, завершить'}).tap();await expect(shooter.locator('.battle-result')).toContainText('завершён');await expect(f.c.locator('#battle-pins')).toBeHidden({timeout:16000});
  assert.deepEqual(f.errors,[]);
 }finally{await f.close();}
});
test('battle UI: placement draft, rotate, narrow/desktop/terminal, history, reduced motion and logout',{timeout:60000},async()=>{
 const f=await fixture();try{
  await open(f.a);await f.a.screenshot({path:'test-results/battle-2.27.0-lobby.png'});
  const invite=await f.store.call(A,'invite',null,{peer:B});await f.store.call(B,'accept',invite.id);await f.a.evaluate(async id=>(await import('/js/battle.js')).openBattle(id),invite.id);
  await expect(f.a.getByRole('button',{name:'Повернуть',exact:false})).toBeVisible();await expect(f.a.getByRole('button',{name:'В бой!',exact:true})).toBeDisabled();
  await f.a.locator('.battle-cell[data-cell="0"]').tap();await expect(f.a.locator('.battle-cell.ship')).toHaveCount(4);await f.a.getByRole('button',{name:'Повернуть',exact:false}).tap();
  await f.a.locator('#battle-back').tap();await f.a.locator('#battle-open').tap();await f.a.locator('.battle-game-row').getByRole('button',{name:'Открыть'}).tap();await expect(f.a.locator('.battle-cell.ship')).toHaveCount(4);
  await f.a.getByRole('button',{name:'Случайно',exact:true}).tap();await expect(f.a.locator('.battle-cell.ship')).toHaveCount(20);
  for(const width of [320,390,1024]){await f.a.setViewportSize({width,height:width===320?568:844});await f.a.evaluate(()=>document.documentElement.dataset.skin='terminal');assert.equal(await f.a.locator('#battle-screen').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(6, 35, 41)');assert.ok(await f.a.locator('#battle-screen').evaluate(e=>e.scrollWidth<=e.clientWidth+1));await f.a.screenshot({path:`test-results/battle-2.27.0-setup-${width}.png`});}
  await f.a.emulateMedia({reducedMotion:'reduce'});await f.a.goBack();await expect(f.a.locator('#battle-screen')).toBeHidden();await expect(f.a.locator('#chat')).toBeVisible();
  await f.a.locator('#battle-open').tap();await f.a.evaluate(async()=>(await import('/js/session.js')).showJoin(true));await expect(f.a.locator('#battle-screen')).toBeHidden();assert.equal(await f.a.locator('#chat').evaluate(e=>e.inert),false);assert.deepEqual(f.errors,[]);
 }finally{await f.close();}
});
