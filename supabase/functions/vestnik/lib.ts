import {parseHTML, DOMParser} from 'linkedom';
import {isUtility} from './area.ts';

export const ZONE='Europe/Astrakhan';
// Улицы разговорного района завода Сталина (подтверждён Кэпом центр + соседние кварталы по карте/официальным границам).
export const AREA_STREET=/нахимов|котельн|литейн|ползунов|золотого затон|берег золотого|александрова|завод.{0,12}(сталина|аспо)/;
export const SOURCES=[
 {id:'edds',url:'https://www.astrgorod.ru/messages_edds',type:'city',name:'ЕДДС',primary:true},
 {id:'power',url:'https://www.astrgorod.ru/messages_edds/114',type:'city',name:'ЕДДС · электричество',primary:true},
 {id:'water',url:'https://www.astrvodokanal.ru/infusions/blog/blog.php',type:'water',name:'Астрводоканал',primary:true},
 {id:'roads',url:'https://www.astrgorod.ru/news-type/dorogi',type:'city',name:'Администрация · дороги',primary:true},
 {id:'events',url:'https://www.astrgorod.ru/news-type/meropriyatiya',type:'city',name:'Администрация · афиша',primary:true},
 {id:'arbuz',url:'https://arbuztoday.ru/feed/',type:'rss',name:'Арбуз',primary:false},
 {id:'rosseti',url:'https://dp.rosseti-yug.ru/res/?state=645&district=%D0%B3.%D0%90%D1%81%D1%82%D1%80%D0%B0%D1%85%D0%B0%D0%BD%D1%8C&filter_set=%D0%9F%D0%BE%D0%BA%D0%B0%D0%B7%D0%B0%D1%82%D1%8C',type:'rosseti',name:'Россети Юг · Астрахань',primary:true,fallback:{url:'https://www.astrgorod.ru/messages_edds/114',type:'city',name:'ЕДДС · резерв объявлений Россетей'}},
 {id:'gas',url:'https://afgro.ru/news/',type:'gas',name:'Газпром газораспределение · Астрахань',primary:true},
 {id:'mchs',url:'https://30.mchs.gov.ru/deyatelnost/press-centr/operativnaya-informaciya',type:'mchs',name:'МЧС · Астраханская область',primary:true,fallback:{url:'https://t.me/s/mchs30',type:'tg',name:'МЧС · официальный Telegram'}}
];
export type Doc={id:string,url:string,title:string,body:string,published:string,source:string,primary:boolean,score:number};
export const compact=(s:any)=>String(s||'').replace(/\s+/g,' ').trim();
export const dayOf=(date=new Date())=>date.toLocaleDateString('sv-SE',{timeZone:ZONE});
function hash(s:string){let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return (h>>>0).toString(16);}
export function score(text:string){
 const t=compact(text).toLowerCase().replace(/ё/g,'е');
 if(!/отключ|авари|дтп|пробк|перекры|огранич|движен|возобнов|подвоз|пожар|газоснабж|водоснабж|светофор|маршрут|шторм|гололед|порыв|ярмарк|концерт|выставк|матч|мастер.класс|кинопоказ|фестивал|турнир|спектакл|лекци|афиша|праздник/.test(t))return 0;
 if(/ежедневный оперативный прогноз|оперативный ежедневный прогноз/.test(t)&&!/штормовое предупреждение|экстренное предупреждение|сильный ветер/.test(t))return 0;
 // Коммунальные отключения интересны только по улицам района друзей; общегородские — лишь серьёзные предупреждения.
 // Broad candidate stage only; private address catalog is enforced before and after the editor.
 if(isUtility(t))return AREA_STREET.test(t)?3:2;
 if(/нахимов|котельн|литейн|ползунов|золотого затон|берег золотого|ул\.?\s*александрова|завод.{0,12}(сталина|аспо)|этажерк|стадион.{0,30}колосов|колосов.{0,30}стадион|дом.{0,15}офицеров.{0,30}каспий/.test(t))return 3;
 if(/(?:стар[а-я]*|нов[а-я]*|милицейск[а-я]*).{0,20}мост|мост.{0,35}(волг|царев)|советск.{0,15}район|левобережн.{0,20}(част|город)|штормовое предупреждение/.test(t))return 2;
 if(/(?:весь|всем|всего|всей).{0,20}(?:город|астрахан)|общегород|массов.{0,25}отключ|экстренное предупреждение|эвакуац|важн.{0,20}(?:объявлен|сообщен)|опасност|крупн.{0,20}дтп/.test(t))return 2;
 return 0;
}
function text(node:any){
 if(!node)return '';
 const n=node.cloneNode(true);
 n.querySelectorAll('script,style,noscript,iframe').forEach((x:any)=>x.remove());
 n.querySelectorAll('br').forEach((x:any)=>x.replaceWith('\n'));
 n.querySelectorAll('p,li,tr').forEach((x:any)=>x.append('\n'));
 n.querySelectorAll('td,th').forEach((x:any)=>x.append(' '));
 return compact(n.textContent);
}
function russianDate(value:string){
 const m=value.match(/(\d{1,2})[/.](\d{1,2})[/.](20\d{2})(?:\s+(\d\d):(\d\d))?/);
 return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}T${m[4]||'00'}:${m[5]||'00'}:00+04:00`:null;
}
function writtenDate(value:string){
 const months=['январ','феврал','март','апрел','ма','июн','июл','август','сентябр','октябр','ноябр','декабр'];
 const m=value.toLowerCase().match(/(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s+(20\d{2})(?:,?\s+(\d\d):(\d\d))?/);
 return m?`${m[3]}-${String(months.findIndex(x=>m[2].startsWith(x))+1).padStart(2,'0')}-${m[1].padStart(2,'0')}T${m[4]||'00'}:${m[5]||'00'}:00+04:00`:null;
}
export function safeUrl(raw:string,base:string){
 try{const u=new URL(raw,base),b=new URL(base);if(u.protocol!=='https:'||u.origin!==b.origin||u.username||u.password)return null;return u.href;}catch{return null;}
}
export function parseSource(source:any,html:string,now=new Date()):Doc[]{
 const {document:d}=parseHTML(html);const docs:Doc[]=[];
 const add=(url:string,title:string,body:string,published:string|null)=>{
  if(!published||!Number.isFinite(Date.parse(published))||Date.parse(published)>+now+300000)return;
  const relevance=score(title+' '+body)||(source.type==='mchs'&&/на контроле|оперативн/i.test(title)?2:0);if(!relevance)return;
  const id=source.type==='water'?`water:${hash(published+'|'+body)}`:`url:${hash(url)}`;
  docs.push({id,url,title:compact(title).slice(0,200),body:compact(body).slice(0,6500),published,
   source:source.name,primary:source.primary,score:relevance});
 };
 if(source.type==='city'){
  for(const row of d.querySelectorAll('.views-row')){
   const a=row.querySelector('.views-field-title a');if(!a)continue;
   const url=safeUrl(a.getAttribute('href')||'',source.url);if(!url)continue;
   const body=row.querySelector('.views-field-body')||row.querySelector('.views-field-field-news-teaser-value');
   // Electrical tables often cover the whole city: retain relevant rows with their time cells.
   const rows=body?[...body.querySelectorAll('tr')]:[];
   const selected=rows.map((r:any)=>{
    const cells=[...r.querySelectorAll('td')].map((c:any)=>text(c)),times=cells.filter(s=>/^\d{1,2}:\d{2}$/.test(s));
    return times.length===2&&cells.length>=3?`С ${times[0]} до ${times[1]}: ${cells.at(-1)}`:text(r);
   }).filter((s:string)=>score('отключение '+s)>0);
   add(url,text(a),selected.length?selected.join('\n'):text(body),russianDate(text(row.querySelector('.date-create'))));
  }
 }else if(source.type==='water'){
  for(const h of d.querySelectorAll('h2')){
   const parent=h.parentElement,date=russianDate(text(parent?.querySelector('.display-block')));
   if(date)add(source.url,text(h),text(parent?.querySelector('.m-t-20')),date);
  }
 }else if(source.type==='gas'){
  for(const h of d.querySelectorAll('.cbp_tmlabel h2 a')){
   const url=safeUrl(h.getAttribute('href')||'',source.url);if(!url)continue;
   const entry=h.closest('li');
   const date=writtenDate(text(entry?.querySelector('.cbp_tmtime')));
   add(url,text(h),text(entry?.querySelector('.cbp_tmlabel')),date);
  }
 }else if(source.type==='mchs'){
  for(const row of d.querySelectorAll('.articles-item')){
   const a=row.querySelector('.articles-item__title'),url=safeUrl(a?.getAttribute('href')||'',source.url);if(!a||!url)continue;
   const title=text(a),body=text(row.querySelector('.articles-item__text'))||title;
   // Operational roll-ups may contain important warnings only in the article itself.
   add(url,title,body,writtenDate(text(row.querySelector('.articles-item__date'))));
  }
 }else if(source.type==='rosseti'){
  for(const row of d.querySelectorAll('table tr')){
   const c=[...row.querySelectorAll('td')].map(text);if(c.length<9||!/астрахан/i.test(c[0]+' '+c[1]+' '+c[8]))continue;
   const start=russianDate(c[3]+' '+c[4]);if(!start)continue;
   const body=`Плановое отключение электричества: ${c[1]}, ${c[2]}. С ${c[3]} ${c[4]} до ${c[5]} ${c[6]}.`;
   const id=`rosseti:${hash(c.slice(0,7).join('|'))}`;
   // Schedules have event dates, not a publication timestamp. Keep that distinction explicit.
   const relevance=score(body);if(relevance)docs.push({id,url:source.url,title:'Плановое отключение электричества',body,published:now.toISOString(),source:source.name,primary:true,score:relevance,published_is_observation:true} as any);
  }
 }else if(source.type==='tg'){
  for(const m of d.querySelectorAll('.tgme_widget_message')){
   const link=m.querySelector('.tgme_widget_message_date');
   const url=safeUrl(link?.getAttribute('href')||'',source.url);if(!url)continue;
   const date=link?.querySelector('time[datetime]')?.getAttribute('datetime')||null;
   const body=text(m.querySelector('.tgme_widget_message_text'));
   if(!body)continue;
   add(url,body.slice(0,120),body,date);
  }
 }else if(source.type==='rss'){
  const xml=new DOMParser().parseFromString(html,'text/xml');
  for(const item of xml.querySelectorAll('item')){
   const url=safeUrl(item.querySelector('link')?.textContent||'',source.url);if(!url)continue;
   const raw=item.querySelector('content\\:encoded')?.textContent||item.querySelector('description')?.textContent||'';
   const body=text(parseHTML('<div>'+raw+'</div>').document.querySelector('div'));
   const date=new Date(item.querySelector('pubDate')?.textContent||'');
   add(url,text(item.querySelector('title')),body,Number.isFinite(+date)?date.toISOString():null);
  }
 }
 return docs;
}
export function mergeDocs(old:Doc[],current:Doc[],now=new Date()){
 const map=new Map<string,Doc>();
 for(const d of [...old,...current])if(d&&d.id&&d.url&&d.body&&+now-Date.parse(d.published)<60*86400000)map.set(d.id,d);
 const sorted=[...map.values()].sort((a,b)=>Date.parse(b.published)-Date.parse(a.published));
 const near=sorted.filter(d=>d.score===3).slice(0,20);
 const roads=sorted.filter(d=>d.score===2&&/мост|движен|транспорт|дорог/i.test(d.title+' '+d.body)).slice(0,15);
 const other=sorted.filter(d=>!near.includes(d)&&!roads.includes(d)).slice(0,8);
 return [...new Map([...near,...roads,...other].map(d=>[d.id,d])).values()];
}
export function detailBody(html:string){
 const {document}=parseHTML(html);return text(document.querySelector('.node .content')||document.querySelector('.field-name-body')||document.querySelector('.news-detail')||document.querySelector('article[itemprop="articleBody"]')||document.querySelector('.article__text')||document.querySelector('.article-content'));
}
export function calendarCode(day:string,days:string){
 const year=+day.slice(0,4),leap=year%4===0&&(year%100!==0||year%400===0);
 if(!new RegExp(`^[012]{${leap?366:365}}$`).test(days))return null;
 const i=Math.round((Date.parse(day+'T00:00:00Z')-Date.UTC(year,0,1))/86400000);
 return i>=0&&i<days.length?+days[i]:null;
}
export function selectQuotes(data:any,docs:Doc[]){
 if(!data||!Array.isArray(data.items)||data.items.length>6)throw Error('Invalid editor output');
 const seen=new Set<string>();const items=[];
 for(const item of data.items){
  const doc=docs.find(d=>d.id===item.id),quote=compact(item.quote);
  if(!doc||seen.has(doc.id)||quote.length<20||quote.length>300||quote.split(' ').length>25||!compact(doc.body).includes(quote))throw Error('Ungrounded editor output');
  if(!['вода','электричество','газ','дороги','транспорт','предупреждение','мероприятие'].includes(item.category))throw Error('Invalid category');
  seen.add(doc.id);items.push({doc,quote,category:item.category});
 }
 return items.slice(0,3);
}
const number=(n:number)=>Math.round(n*10)/10;
const signed=(n:number)=>(n>0?'+':'')+number(n);
export const categoryIcon=(category:string)=>({вода:'💧',электричество:'⚡',газ:'🔥',дороги:'🚧',транспорт:'🚌',предупреждение:'⚠️',мероприятие:'🎭'}[category]||'📌');
function weatherLabel(code:number){
 if(code===0)return ['☀️','ясно'];
 if(code===1)return ['🌤️','малооблачно'];
 if(code===2)return ['⛅','переменная облачность'];
 if(code===3)return ['☁️','пасмурно'];
 if([45,48].includes(code))return ['🌫️','туман'];
 if([51,53,55].includes(code))return ['🌦️','морось'];
 if([56,57].includes(code))return ['🌧️','ледяная морось'];
 if([61,63,65,80,81,82].includes(code))return ['🌧️','дождь'];
 if([66,67].includes(code))return ['🌧️','ледяной дождь'];
 if([71,73,75,77,85,86].includes(code))return ['🌨️','снег'];
 if([95,96,97,99].includes(code))return ['⛈️','гроза'];
 return ['📆',''];
}
export function weatherLines(station:any,night:any,forecast:any,now:Date,day:string){
 const lines=[];const age=station?+now-Date.parse(station.measured_at):Infinity;
 if(station?.valid&&age>=-60000&&age<=180000&&Number.isFinite(station.temperature)&&Number.isFinite(station.humidity)){
  const clock=new Date(station.measured_at).toLocaleTimeString('ru-RU',{timeZone:ZONE,hour:'2-digit',minute:'2-digit'});
  lines.push(`🌡️ Станция ${clock}: ${signed(station.temperature)} °C.`,`💧 Влажность: ${Math.round(station.humidity)}%.`);
  if(night&&Number.isFinite(night.temperature)&&Math.abs(Date.parse(night.measured_at)-Date.parse(day+'T00:00:00+04:00'))<=20*60000){
   const change=number(station.temperature-night.temperature);
   lines.push(change===0?'🌙 С полуночи температура не изменилась.':`🌙 За ночь ${change<0?'похолодало':'потеплело'} на ${Math.abs(change)} °C.`);
  }
 }else lines.push('🌡️ Свежих показаний станции пока нет.');
 lines.push('');
 const d=forecast?.daily;
 if(d?.time?.[0]===day&&[d.temperature_2m_max?.[0],d.precipitation_probability_max?.[0],d.wind_speed_10m_max?.[0]].every(Number.isFinite)){
  const [icon,label]=weatherLabel(d.weather_code?.[0]);
  lines.push(`${icon} Днём до ${signed(d.temperature_2m_max[0])} °C${label?' · '+label:''}.`,
   `☔ Вероятность осадков: ${d.precipitation_probability_max[0]}%.`,`💨 Ветер до ${number(d.wind_speed_10m_max[0])} м/с.`);
  const h=forecast.hourly,idx=h?.time?.indexOf(day+'T09:00'),mid=h?.time?.indexOf(day+'T00:00');
  if(idx>=0&&Number.isFinite(h.pressure_msl?.[idx])){
   const p=h.pressure_msl[idx]*0.750061683,change=mid>=0&&Number.isFinite(h.pressure_msl[mid])?(h.pressure_msl[idx]-h.pressure_msl[mid])*0.750061683:null;
   lines.push(`🎚️ Давление по модели: ${Math.round(p)} мм рт. ст.${change===null?'':` (с полуночи ${signed(change)} мм)`}.`);
  }
 }else lines.push('📆 Прогноз временно недоступен.');
 return lines;
}
export function renderBulletin({day,station,night,forecast,items,health,editorMode,now=new Date()}:any){
 const date=new Date(day+'T09:00:00+04:00').toLocaleDateString('ru-RU',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long'});
 const lines=['👋 Доброе утро, Астрахань!',`📅 ${date[0].toUpperCase()+date.slice(1)}`,`📍 Район завода Сталина`,'',...weatherLines(station,night,forecast,now,day),''];
 if(items.length){
  lines.push(items.some((item:any)=>item.category!=='мероприятие')?'❗ Важно рядом и по дороге:':'📌 Рядом и по дороге:');
  for(const item of items){
   const part=`${categoryIcon(item.category)} ${item.category[0].toUpperCase()+item.category.slice(1)}${item.doc.primary?'':` · ${item.doc.source}`}: ${item.quote}\n${item.doc.url}`;
   if([...lines,part].join('\n').length<1660)lines.push(part);
  }
 }else if(editorMode==='ai'&&health.filter((s:any)=>s.ok&&s.primary).length>=4)
  lines.push('✅ В проверенных источниках важных объявлений по району нет.');
 else lines.push('⚠️ Полная проверка местных объявлений пока недоступна.');
 if(health.some((s:any)=>!s.ok))lines.push('⚠️ Часть источников недоступна; сводка может быть неполной.');
 else if(health.some((s:any)=>s.degraded))lines.push('ℹ️ Часть объявлений проверена через резервные официальные источники.');
 if(editorMode!=='ai')lines.push('⚠️ Редактор недоступен: местные объявления проверьте в ЕДДС.');
 if(editorMode!=='ai')lines.push('ЕДДС: https://www.astrgorod.ru/messages_edds');
 if(!items.length&&editorMode==='ai'&&health.every((s:any)=>s.ok))lines.push('','Хорошего дня, друзья! ☕');
 const result=lines.join('\n');if(result.length>2000)throw Error('Bulletin too long');return result;
}

export async function fingerprint(doc:Doc){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(compact(doc.title+' '+doc.body)));
 return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export async function monitorCandidates(current:Doc[],seen:any[],now:Date){
 const fingerprints=await Promise.all(current.map(async doc=>({id:doc.id,fingerprint:await fingerprint(doc)})));
 const documents=current.filter((doc,i)=>{
  const previous=seen.find(x=>x.id===doc.id);
  return previous?previous.fingerprint!==fingerprints[i].fingerprint:
   +now-Date.parse(doc.published)<=36*3600000&&Date.parse(doc.published)<=+now+300000;
 });
 return {documents,fingerprints};
}
export async function noticeRecords(items:any[],history:any[]){
 const out=[];
 for(const item of items){
  if(item.category==='мероприятие')throw Error('Events are not urgent');
  const updateOf=item.update_of||'';
  if(updateOf&&!history.some(h=>h.event_key===updateOf))throw Error('Unknown update');
  // The same address/time may recur on another date; don't suppress a new day's outage.
  const revision=await fingerprint({...item.doc,title:item.category+' '+item.doc.published.slice(0,10),body:compact(item.quote).toLowerCase().replace(/ё/g,'е')});
  const sourceFingerprint=await fingerprint(item.doc);
  if(history.some(h=>h.revision===revision||h.id===item.doc.id&&h.category===item.category&&h.fingerprint===sourceFingerprint))continue;
  if(out.some(h=>h.revision===revision))continue;
  out.push({event_key:updateOf||revision,revision,id:item.doc.id,url:item.doc.url,title:item.doc.title,
   category:item.category,quote:item.quote,source:item.doc.source,primary:item.doc.primary,fingerprint:sourceFingerprint,update_of:updateOf});
 }
 return out;
}
export function currentNotice(item:any,now:Date){
 const quote=compact(item.quote),title=compact(item.doc.title);
 const fullRange=quote.match(/с\s+(\d{1,2})\.(\d{1,2})\.(20\d{2})\s+(\d{1,2}):(\d{2})\s+до\s+(\d{1,2})\.(\d{1,2})\.(20\d{2})\s+(\d{1,2}):(\d{2})/i);
 if(fullRange){
  const stamp=(i:number)=>Date.parse(`${fullRange[i+2]}-${fullRange[i+1].padStart(2,'0')}-${fullRange[i].padStart(2,'0')}T${fullRange[i+3].padStart(2,'0')}:${fullRange[i+4]}:00+04:00`);
  const start=stamp(1),end=stamp(6);
  return Number.isFinite(start)&&Number.isFinite(end)&&end>+now&&start<=+now+86400000;
 }
 const literal=quote.match(/(\d{1,2})[./](\d{1,2})[./](20\d{2})/)||title.match(/(\d{1,2})[./](\d{1,2})[./](20\d{2})/);
 const dated=literal?`${literal[3]}-${literal[2].padStart(2,'0')}-${literal[1].padStart(2,'0')}`:null;
 const range=quote.match(/(?:^|\s)с\s+(\d{1,2}):(\d{2})\s+до\s+(\d{1,2}):(\d{2})/i);
 if(range){
  const day=dated||dayOf(new Date(item.doc.published));
  const start=Date.parse(`${day}T${range[1].padStart(2,'0')}:${range[2]}:00+04:00`);
  let end=Date.parse(`${day}T${range[3].padStart(2,'0')}:${range[4]}:00+04:00`);
  if(end<start)end+=86400000;
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=+now||start>+now+86400000)return false;
 }else if(dated&&/планов/i.test(title)){
  const start=Date.parse(dated+'T00:00:00+04:00');
  if(!Number.isFinite(start)||start+86400000<=+now||start>+now+86400000)return false;
 }
 if(/пробк|затор/i.test(quote+' '+title)){
  const age=+now-Date.parse(item.doc.published);
  if(age>3600000||age<0)return false;
 }
 return true;
}
export function renderAlerts(items:any[],now=new Date()){
 if(!items.length)return null;
 const clock=now.toLocaleString('ru-RU',{timeZone:ZONE,day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
 const lines=[`❗ Важное по Астрахани · ${clock}`,''];
 for(const item of items)lines.push(`${categoryIcon(item.category)} ${item.update_of?'🔄 Обновление · ':''}${item.category[0].toUpperCase()+item.category.slice(1)}${item.primary?'':` · ${item.source}`}: ${item.quote}\n${item.url}`);
 const text=lines.join('\n');if(text.length>2000)throw Error('Alert too long');return text;
}
