const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium,expect}=require('@playwright/test');
const root=path.resolve(__dirname,'..');
test('PWA: один старый датчик, два независимых графика, установка и offline-shell',{timeout:45000},async()=>{
 const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
 let calls=0;
 const server=http.createServer((req,res)=>{
  if(req.url==='/rpc/meteostation_public_get'){
   calls++;const now=Date.now();res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({server_time:new Date(now).toISOString(),station:{id:'astrakhan-lit'},
    latest:{received_at:new Date(now).toISOString(),measured_at:new Date(now).toISOString(),sensor_valid:true,temperature:24.6,humidity:32.1,pressure_valid:true,pressure_mmhg:517,pressure_suspect:true},
    history:Array.from({length:15},(_,i)=>({time:new Date(now-(14-i)*60000).toISOString(),temperature:24+i*.1,humidity:32+i,pressure_mmhg:517}))}));return;
  }
  let name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(name.endsWith('/'))name+='index.html';
  const file=path.resolve(root,'.'+name);if(!file.startsWith(root+path.sep)||!mime[path.extname(file)]||!fs.existsSync(file)){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(file)],'Cache-Control':'no-store'});res.end(name==='/meteo/config.js'?"export const API_URL='/rpc/meteostation_public_get';export const PUBLISHABLE_KEY='fixture';":fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;try{
  browser=await chromium.launch({channel:'chrome',headless:true});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow'});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await context.route('https://**',route=>route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port+'/meteo/');
  await expect(page.locator('#meteo-status')).toHaveText('Станция на связи');await expect(page.locator('#meteo-temp')).toHaveText('+24,6');
  await expect(page.locator('.meteo-channel-chart')).toHaveCount(2);await expect(page.locator('#meteo-pressure')).toHaveCount(0);
  assert.deepEqual(await page.locator('.meteo-channel-chart').evaluateAll(nodes=>nodes.map(n=>n.dataset.channel)),['temperature','humidity']);
  await expect(page.locator('.meteo-channel-chart h4')).toHaveText(['Температура · °C','Влажность · %']);
  await expect(page.locator('#install-banner')).toBeVisible();
  for(const period of ['30 мин','1 ч','3 ч','6 ч','12 ч','24 ч']){await page.getByRole('button',{name:period,exact:true}).click();await expect(page.locator('#meteo-screen')).toHaveAttribute('aria-busy','false');await expect(page.locator('.meteo-channel-chart')).toHaveCount(2);}
  for(const width of [320,390,1024]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
  await page.setViewportSize({width:390,height:844});await page.locator('#meteo-screen').evaluate(e=>e.scrollTop=0);
  await page.screenshot({path:path.join(root,'test-results/meteo-single-sensor-pwa.png')});
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise(r=>navigator.serviceWorker.addEventListener('controllerchange',r,{once:true}));});
  assert.ok(calls>=6);await context.setOffline(true);await page.reload();await expect(page.locator('#meteo-screen')).toBeVisible();
  const names=await page.evaluate(()=>caches.keys());assert.ok(names.some(x=>x.startsWith('astrakhan-meteo-shell:1.1.1:')));
  await context.setOffline(false);await page.evaluate(()=>dispatchEvent(new Event('online')));await expect(page.locator('#meteo-status')).toHaveText('Станция на связи');
  assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
});
