// Независимый кэш PWA метеостанции 1.1.0. Данные API не кэшируются.
const VERSION='1.1.0',PREFIX='astrakhan-meteo-shell:',CACHE=PREFIX+VERSION+':'+self.registration.scope;
const FILES=['./','./app.js','./install.js','./api.js','./config.js','./dashboard.js','./weather-model.js','./weather.css','./app.css','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./icon-maskable.png','./apple-touch-icon.png','./assets/chat-nautical.png'].map(p=>new URL(p,self.registration.scope).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
 try{const cache=await caches.open(CACHE);
  const results=await Promise.allSettled(FILES.map(async url=>{const r=await fetch(url,{cache:'reload',credentials:'omit'});if(!r.ok)throw Error('Оболочка недоступна');await cache.put(url,r);}));
  if(results.some(r=>r.status==='rejected'))throw Error('Неполная оболочка');
  await self.skipWaiting();
 }catch(error){await caches.delete(CACHE);throw error;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name.endsWith(':'+self.registration.scope)&&name!==CACHE)await caches.delete(name);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url),root=new URL('./',self.registration.scope),index=new URL('index.html',root);
 if(event.request.method!=='GET'||url.origin!==root.origin||!url.pathname.startsWith(root.pathname))return;
 const target=event.request.mode==='navigate'&&(url.pathname===root.pathname||url.pathname===index.pathname)?root.href:url.href;
 if(!FILES.includes(target))return;
 event.respondWith((async()=>{const cache=await caches.open(CACHE);return await cache.match(target)||fetch(event.request);})());
});
