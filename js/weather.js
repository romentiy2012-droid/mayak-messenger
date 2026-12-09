import {$,api,state} from './core.js';
import {stationNight,stationTime,channelValid,series,chartScale,chartPath,weatherName,WEATHER_WINDOWS,WEATHER_LABELS} from './weather-model.js';

let root=null,selected=60,snapshot=null,owner=null,timer=null,clockTimer=null,renderTimer=null,epoch=0,active=false,networkError='',skew=0,previousScroll=0,previousFocus=null;
const NS='http://www.w3.org/2000/svg';
const node=(tag,cls,text)=>{let e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const svg=(tag,attrs={})=>{const e=document.createElementNS(NS,tag);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,String(v));return e;};
const num=(v,digits=1)=>typeof v==='number'&&Number.isFinite(v)?new Intl.NumberFormat('ru-RU',{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(v):'—';
const now=()=>Date.now()+skew;
function icon(night,code){
 const known=[0,1,2,3,45,48,51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,99].includes(code);
 const s=svg('svg',{viewBox:'-6 -6 76 76',role:'img','aria-label':known?weatherName(code):'Нет данных о погоде'});
 if(!known){s.append(svg('circle',{cx:32,cy:30,r:19,class:'weather-unknown'}),svg('path',{d:'M23 30h18',class:'weather-unknown'}));return s;}
 if(code<=2){
  if(night){s.append(svg('path',{d:'M34 8a19 19 0 1 0 21 26A18 18 0 0 1 34 8',class:'weather-moon'}));}
  else {s.append(svg('circle',{cx:29,cy:26,r:12,class:'weather-sun'}));const rays=svg('g',{class:'weather-rays'});for(let i=0;i<8;i++){let a=i*Math.PI/4;rays.append(svg('line',{x1:29+17*Math.cos(a),y1:26+17*Math.sin(a),x2:29+21*Math.cos(a),y2:26+21*Math.sin(a),class:'weather-ray'}));}s.append(rays);}
 }
 if(code!==0){const d='M17 48a10 10 0 0 1-1-20 14 14 0 0 1 26-3 12 12 0 1 1 4 23Z';
  const rear=svg('g',{class:'weather-cloud-rear'});rear.append(svg('path',{d,transform:'translate(-3 -7) scale(.92)',class:'weather-cloud'}));
  const front=svg('g',{class:'weather-cloud-front'});front.append(svg('path',{d,class:'weather-cloud'}));s.append(rear,front);
 }
 if(code>=95)s.append(svg('path',{d:'m35 42-9 12h8l-4 9 14-14h-9l5-7',class:'weather-lightning'}));
 if((code>=71&&code<=77)||code===85||code===86){for(const [i,x]of [21,34,47].entries())s.append(svg('path',{d:`M${x-2} 51l4 4m-4 0 4-4`,class:'weather-snow',style:`animation-delay:${-i*.8}s`}));}
 else if(code>=51){for(const [i,x]of [21,34,47].entries())s.append(svg('path',{d:`m${x} 48-3 6`,class:'weather-rain',style:`animation-delay:${-i*.3}s`}));}
 if(code===45||code===48){s.append(svg('path',{d:'M10 51h38M17 61h31',class:'weather-fog'}),svg('path',{d:'M18 56h38',class:'weather-fog weather-fog-back'}));}return s;
}
function renderIcons(night,weather){
 const code=weather?.code,key=String(code)+':'+night;
 const title=weather?(now()/1000-weather.observed_at>7200?'Архив · ':'')+weatherName(code)+' · '+stationTime(weather.observed_at*1000).clock:'Нет данных о погоде';
 for(const id of ['meteo-top-icon','meteo-icon']){const holder=$(id);holder.title=title;
  // Не перезапускаем анимацию при каждом опросе и пересчёте давности.
  if(holder.dataset.weatherKey!==key){holder.dataset.weatherKey=key;holder.replaceChildren(icon(night,code));}
 }
}
function make(){
 root=node('section','meteo-screen');root.id='meteo-screen';root.hidden=true;root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-labelledby','meteo-title');
 root.innerHTML=`<div class="meteo-wrap"><header class="meteo-topbar"><button type="button" id="meteo-back" class="meteo-back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h12"/></svg>Назад в чат</button><span class="meteo-brand">МАЯК <b>/</b> МЕТЕО</span><div id="meteo-top-icon" class="meteo-weather-icon meteo-header-weather"></div></header>
 <main class="meteo-main"><header class="meteo-heading"><div><p class="meteo-eyebrow">ВАША МЕТЕОСТАНЦИЯ</p><h1 id="meteo-title"><svg class="meteo-location-pin" viewBox="0 0 24 30" aria-hidden="true"><path d="M12 0A12 12 0 0 0 0 12c0 8 12 18 12 18s12-10 12-18A12 12 0 0 0 12 0Zm0 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z" fill-rule="evenodd"/></svg>Астрахань</h1><p class="meteo-location">5-я Литейная</p><p id="meteo-date" class="meteo-date"></p></div><div class="meteo-clock-wrap"><span id="meteo-dayphase"></span><time id="meteo-clock"><span id="meteo-hours">--</span><span class="meteo-clock-separator" aria-hidden="true">:</span><span id="meteo-minutes">--</span><span class="meteo-clock-separator" aria-hidden="true">:</span><span id="meteo-seconds">--</span></time><span>Время Астрахани</span></div></header>
 <p id="meteo-alert" class="meteo-alert" role="status" hidden></p>
 <section class="meteo-card meteo-sensor" aria-label="Показания уличного датчика"><div class="meteo-card-top"><h2>Улица / датчик</h2><span id="meteo-status" class="meteo-status">Подключаемся…</span></div>
 <div class="meteo-measures"><div class="meteo-measure"><div class="meteo-number meteo-temperature"><span id="meteo-temp">—</span><small>°C</small></div><p><svg viewBox="0 0 16 24" aria-hidden="true"><path d="M5 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0ZM8 8v10"/></svg>Температура</p></div><div class="meteo-measure"><div class="meteo-number meteo-humidity"><span id="meteo-rh">—</span><small>%</small></div><p><svg viewBox="0 0 20 24" aria-hidden="true"><path d="M10 2S3 10 3 15a7 7 0 0 0 14 0C17 10 10 2 10 2ZM6 15a4 4 0 0 0 4 4"/></svg>Влажность</p></div></div>
 <div class="meteo-pressure-row"><span>Атмосферное давление</span><strong><span id="meteo-pressure">—</span> <small>мм рт. ст.</small></strong><span id="meteo-pressure-note"></span></div>
 <div class="meteo-sample-line"><span id="meteo-sampled">Ждём первое измерение</span><span id="meteo-device"></span></div>
 <div class="meteo-chart-heading"><h3>История датчика</h3><div class="meteo-legend"><span>Температура, °C</span><span>Влажность, %</span><span>Давление, мм рт. ст.</span></div></div>
 <div id="meteo-windows" class="meteo-windows" role="group" aria-label="Период графика"></div><div id="meteo-chart" class="meteo-chart"></div>
 <p class="meteo-chart-note">Три графика со своими шкалами. Пропуски показаны разрывами.</p></section>
 <section class="meteo-card meteo-city" aria-label="Интернет-погода по Астрахани"><div class="meteo-card-top"><h2>Интернет / город</h2><span id="meteo-weather-age"></span></div><div class="meteo-city-row"><div><h3 id="meteo-weather-name">Ждём погоду</h3><p id="meteo-city-values" class="meteo-city-values">—</p><p id="meteo-city-extra"></p></div><div id="meteo-icon" class="meteo-weather-icon"></div></div><p class="meteo-source">Open-Meteo · расчётная погода по городу</p></section>
 <footer class="meteo-footnote"><span>Измерения поступают раз в минуту. История на сервере — 30 дней.</span><span id="meteo-sync" aria-live="polite"></span></footer></main></div>`;
 document.body.append(root);
 for(let i=0;i<WEATHER_WINDOWS.length;i++){let b=node('button','',WEATHER_LABELS[i]);b.type='button';b.dataset.minutes=String(WEATHER_WINDOWS[i]);b.setAttribute('aria-pressed',String(selected===WEATHER_WINDOWS[i]));b.addEventListener('click',()=>{selected=WEATHER_WINDOWS[i];for(const button of $('meteo-windows').children)button.setAttribute('aria-pressed',String(Number(button.dataset.minutes)===selected));render();load();});$('meteo-windows').append(b);}
 $('meteo-back').addEventListener('click',()=>closeWeather());
 root.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeWeather();}if(event.key==='Tab'){const all=[...root.querySelectorAll('button:not(:disabled),a[href]')].filter(e=>e.getClientRects().length),first=all[0],last=all.at(-1);if(event.shiftKey&&document.activeElement===first){last.focus();event.preventDefault();}else if(!event.shiftKey&&document.activeElement===last){first.focus();event.preventDefault();}}});
}
function drawChart(history){
 const area=$('meteo-chart');area.replaceChildren();const instant=now();
 for(const [key,title,unit,color,cls] of [['temperature','Температура','°C','#43e6e6','meteo-t-line'],['humidity','Влажность','%','#ffe278','meteo-h-line'],['pressure_mmhg','Давление','мм рт. ст.','#70e7ad','meteo-p-line']]){
  const card=node('section','meteo-channel-chart');card.dataset.channel=key;card.append(node('h4','',title+' · '+unit));
  const points=series(history,instant,selected,key);
  if(!points.length){card.append(node('p','meteo-chart-empty',!snapshot?.latest?'История появится после подключения ESP32':'За выбранный период нет измерений'));area.append(card);continue;}
  const scale=chartScale(points,key),chart=svg('svg',{viewBox:'0 0 640 190',role:'img','aria-label':title+' за '+WEATHER_LABELS[WEATHER_WINDOWS.indexOf(selected)]+', '+unit}),id='meteo-fill-'+key,defs=svg('defs'),gradient=svg('linearGradient',{id,x1:0,y1:0,x2:0,y2:1});
  gradient.append(svg('stop',{offset:'0%','stop-color':color,'stop-opacity':.25}),svg('stop',{offset:'100%','stop-color':color,'stop-opacity':0}));defs.append(gradient);chart.append(defs);
  for(let i=0;i<5;i++){const x=48+i*136;chart.append(svg('line',{x1:x,y1:31,x2:x,y2:151,class:'meteo-grid'}));const m=selected*(4-i)/4,text=svg('text',{x,y:178,'text-anchor':'middle',class:'meteo-axis'});text.textContent=i===4?'сейчас':m<60?'−'+num(m,0)+'м':'−'+num(m/60,m%60?1:0)+'ч';chart.append(text);}
  for(let i=0;i<3;i++){const y=31+i*60;chart.append(svg('line',{x1:48,y1:y,x2:592,y2:y,class:'meteo-grid'}));const text=svg('text',{x:39,y:y+4,'text-anchor':'end',class:'meteo-axis'});text.textContent=num(scale.high-i*(scale.high-scale.low)/2,1);chart.append(text);}
  const d=chartPath(points,key,instant,selected,scale);
  for(const segment of d.match(/M[^M]+/g)||[]){const pairs=segment.slice(1).split('L');if(pairs.length>1)chart.append(svg('path',{d:segment+'L'+pairs.at(-1).split(' ')[0]+' 151L'+pairs[0].split(' ')[0]+' 151Z',fill:'url(#'+id+')',class:'meteo-chart-fill'}));}
  chart.append(svg('path',{d,class:cls}));
  for(const segment of d.match(/M[^M]+/g)||[]){const [x,y]=segment.slice(1).split('L')[0].split(' ');chart.append(svg('circle',{cx:x,cy:y,r:2.4,class:cls+' meteo-point'}));}
  card.append(chart,node('p','meteo-chart-summary',points.length+' измерений · '+num(Math.min(...points.map(p=>p[key])))+'…'+num(Math.max(...points.map(p=>p[key])))+' '+unit));area.append(card);
 }
}
function tick(){
 if(!active)return;const date=stationTime(now()),night=stationNight(now(),snapshot?.latest?.weather);
 root.dataset.theme=night?'dark':'light';$('meteo-hours').textContent=date.hours;$('meteo-minutes').textContent=date.minutes;$('meteo-seconds').textContent=date.seconds;
 $('meteo-clock').setAttribute('aria-label',date.clockSeconds);$('meteo-clock').dateTime=new Date(now()).toISOString();$('meteo-date').textContent=date.date;$('meteo-dayphase').textContent=night?'Ночь':'День';
}
function scheduleClock(){
 clearTimeout(clockTimer);if(!active)return;if(!document.hidden)tick();
 clockTimer=setTimeout(scheduleClock,1000-now()%1000+5);
}
function render(){
 if(!active)return;tick();const d=snapshot?.latest,w=d?.weather;
 const tValid=channelValid(d,'temperature'),hValid=channelValid(d,'humidity'),pValid=channelValid(d,'pressure_mmhg');
 const received=Date.parse(d?.received_at),fresh=Number.isFinite(received)&&now()-received<=180000;
 const status=!snapshot?'Подключаемся…':!d?'Станция ещё не подключена':!fresh?'Станция не на связи':!(tValid&&hValid)?'Ошибка датчика':'Станция на связи';
 $('meteo-status').textContent=status;$('meteo-status').dataset.state=d&&fresh&&d.sensor_valid?'online':'waiting';
 $('meteo-temp').textContent=tValid?(d.temperature>0?'+':'')+num(d.temperature):'—';$('meteo-rh').textContent=hValid?num(d.humidity):'—';
 $('meteo-sampled').textContent=d?(fresh?'Измерение: ':'Последнее измерение: ')+new Date(d.measured_at).toLocaleString('ru-RU',{timeZone:'Europe/Astrakhan',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'Ждём первое измерение';
 $('meteo-device').textContent=d?'ESP32 · '+d.firmware:'';
 const note=networkError||(d&&!fresh?'Показаны последние полученные данные. Новых пакетов от станции пока нет.':d&&!d.sensor_valid?'Станция подключена. Недоступные каналы показаны прочерками.':'');
 $('meteo-alert').textContent=note;$('meteo-alert').hidden=!note;
 $('meteo-sync').textContent=networkError?'Нет связи с сервером':snapshot?'Данные обновляются автоматически':'Получаем показания…';
 $('meteo-pressure').textContent=pValid?num(d.pressure_mmhg):'—';
 $('meteo-pressure-note').textContent=pValid?(d.pressure_suspect?'Точность давления не проверена':'BMP280 · местное давление'):'Нет показания BMP280';
 drawChart(snapshot?.history);
 if(w){const age=now()/1000-w.observed_at;$('meteo-weather-age').textContent=(age>7200?'Архив · ':'')+stationTime(w.observed_at*1000).clock;
  $('meteo-weather-name').textContent=weatherName(w.code);$('meteo-city-values').textContent=(w.temperature>0?'+':'')+num(w.temperature)+' °C / '+num(w.humidity,0)+'%';
  $('meteo-city-extra').textContent='Ощущается '+num(w.feels_like,0)+' °C · ветер '+num(w.wind)+' м/с';
 }else{$('meteo-weather-age').textContent='Нет данных';$('meteo-weather-name').textContent='Ждём интернет-погоду';$('meteo-city-values').textContent='—';$('meteo-city-extra').textContent='Появится после первого пакета станции.';}
 renderIcons(root.dataset.theme==='dark',w);
}
async function load(){
 if(!active||document.hidden||!state.user)return;const current=++epoch,id=state.user.id,minutes=selected;
 root.setAttribute('aria-busy','true');
 try {
  const data=await api('weather?minutes='+minutes);
  if(!active||current!==epoch||state.user?.id!==id||selected!==minutes)return;
  if(!data?.station||!Array.isArray(data.history)||!Number.isFinite(Date.parse(data.server_time)))throw Error('Неверный ответ сервера');
  snapshot=data;skew=Date.parse(data.server_time)-Date.now();networkError='';
 }catch(error){if(current!==epoch||!active)return;networkError=error.status===401||error.status===403?'Нет доступа к метеостанции. Войдите в Маяк.':'Не удалось обновить данные. Повторим после восстановления связи.';}
 finally {if(current===epoch&&active){root.setAttribute('aria-busy','false');render();scheduleClock();}}
}
export function openWeather(push=true){
 if(!state.user||active)return;if(!root)make();
 selected=60;for(const button of $('meteo-windows').children)button.setAttribute('aria-pressed',String(Number(button.dataset.minutes)===selected));
 if(owner!==state.user.id){snapshot=null;skew=0;owner=state.user.id;}
 previousFocus=document.activeElement;previousScroll=$('messages-scroll').scrollTop;
 document.dispatchEvent(new Event('mayak-expression-close'));
 if(document.activeElement?.matches('textarea,input'))document.activeElement.blur();
 active=true;root.hidden=false;$('chat').inert=true;document.body.dataset.meteoOpen='true';document.body.dataset.meteoPaused=String(document.hidden);
 if(push)history.pushState({...history.state,mayakWeather:true},'',location.pathname+location.search+'#weather');
 networkError='';render();$('meteo-back').focus({preventScroll:true});load();timer=setInterval(load,30000);scheduleClock();renderTimer=setInterval(()=>{if(!document.hidden)render();},10000);
}
export function closeWeather(back=true){
 if(!active)return;active=false;++epoch;clearInterval(timer);clearTimeout(clockTimer);clearInterval(renderTimer);root.hidden=true;$('chat').inert=false;delete document.body.dataset.meteoOpen;delete document.body.dataset.meteoPaused;
 $('messages-scroll').scrollTop=previousScroll;if(state.user&&previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
 if(back&&history.state?.mayakWeather)history.back();
}
export function initWeather(){
 $('weather-button').addEventListener('click',()=>openWeather());
 window.addEventListener('popstate',()=>{if(location.hash==='#weather'&&state.user)openWeather(false);else closeWeather(false);});
 window.addEventListener('online',()=>{if(active)load();});
 document.addEventListener('visibilitychange',()=>{if(active){document.body.dataset.meteoPaused=String(document.hidden);if(!document.hidden){render();load();}}});
 document.addEventListener('mayak-context-changed',()=>{if(!state.user||owner&&owner!==state.user.id){closeWeather(false);snapshot=null;owner=null;if(location.hash==='#weather')history.replaceState(null,'',location.pathname+location.search);}});
}
