const {test}=require('node:test'),assert=require('node:assert/strict');
const lib=require('./vestnik-helper.cjs')('lib'),now=new Date('2026-12-03T05:00:00Z');
test('new primary collectors: Rosseti schedules distinguish observation and event dates; gas and MChS retain article links',()=>{
 const r=lib.parseSource(lib.SOURCES.find(s=>s.id==='rosseti'),'<table><tr><td>г.Астрахань</td><td>Астрахань</td><td>1-я Котельная, 4</td><td>04.12.2026</td><td>09:00</td><td>04.12.2026</td><td>18:00</td><td>РЭС</td><td>Астраханьэнерго</td></tr></table>',now);
 assert.equal(r.length,1);assert.equal(r[0].published_is_observation,true);assert.match(r[0].body,/04.12.2026 09:00/);assert.match(r[0].id,/^rosseti:/);
 assert.equal(lib.currentNotice({doc:r[0],quote:r[0].body},new Date('2026-12-04T15:00:00Z')),false);
 assert.equal(lib.currentNotice({doc:r[0],quote:r[0].body},new Date('2026-12-04T06:00:00Z')),true);
 const g=lib.parseSource(lib.SOURCES.find(s=>s.id==='gas'),'<li><div class="cbp_tmtime">3 декабря 2026</div><div class="cbp_tmlabel"><h2><a href="/news/work/">Плановое отключение газа</a></h2><p>1-я Котельная, 4</p></div></li>',now);
 assert.equal(g.length,1);assert.equal(g[0].url,'https://afgro.ru/news/work/');assert.equal(g[0].primary,true);
 const m=lib.parseSource(lib.SOURCES.find(s=>s.id==='mchs'),'<div class="articles-item"><a class="articles-item__title" href="/deyatelnost/press-centr/operativnaya-informaciya/1">Экстренное предупреждение</a><div class="articles-item__text">В Астрахани ожидается штормовое предупреждение.</div><span class="articles-item__date">3 декабря 2026, 06:35</span></div>',now);
 assert.equal(m.length,1);assert.equal(m[0].published,'2026-12-03T06:35:00+04:00');
 assert.match(lib.detailBody('<article itemprop="articleBody"><p>Порывы ветра до 25 м/с.</p></article>'),/25 м\/с/);
});
test('collectors use named official fallbacks when primary hosts are unavailable',async()=>{
 const edge=require('./vestnik-helper.cjs')();
 const html='<div class="views-row"><span class="date-create">03/12/2026 08:00</span><div class="views-field-title"><a href="/content/power">Отключение электричества</a></div><div class="views-field-body">1-я Котельная, 4.</div></div>';
 const tg='<div class="tgme_widget_message"><a class="tgme_widget_message_date" href="https://t.me/mchs30/1"><time datetime="2026-12-03T02:00:00Z"></time></a><div class="tgme_widget_message_text">Экстренное предупреждение: в Астрахани ожидаются сильные порывы ветра.</div></div>';
 const fetcher=async url=>{if(url.includes('messages_edds/114'))return new Response(html);if(url==='https://t.me/s/mchs30')return new Response(tg);throw Error('offline');};
 const area={streets:[{name:'1-я Котельная улица',partial:false}],houses:{'1-я Котельная улица':{inside:['4'],outside:[]}}};
 const r=await edge.collect(now,fetcher,area);
 for(const id of ['rosseti','mchs']){const h=r.health.find(s=>s.id===id);assert.equal(h.ok,true);assert.equal(h.degraded,true);assert.ok(h.via);}
 assert.ok(r.documents.some(d=>d.source==='МЧС · официальный Telegram'));
});
