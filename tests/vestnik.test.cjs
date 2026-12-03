const {test}=require('node:test'),assert=require('node:assert/strict');
const lib=require('./vestnik-helper.cjs')('lib'),now=new Date('2026-12-03T03:57:00Z');
test('calendar: local date, working Saturday, shortened day, holiday and invalid/error responses',()=>{
 assert.equal(lib.dayOf(new Date('2026-12-03T21:00:00Z')),'2026-12-04');
 const days=Array(365).fill('1');days[337]='2';assert.equal(lib.calendarCode('2026-12-04',days.join('')) ,2);
 days[338]='0';assert.equal(lib.calendarCode('2026-12-05',days.join('')),0);
 assert.equal(lib.calendarCode('2026-12-06',days.join('')),1);
 for(const x of ['199','',days.join('')+'1',days.join('').replace('2','8')])assert.equal(lib.calendarCode('2026-12-04',x),null);
});
test('geo filter: nearby street variants, city bridge, other city/area and routine risk forecast',()=>{
 assert.equal(lib.score('Отключение воды по ул. Адм.Нахимова'),3);
 assert.equal(lib.score('Авария на 1-й Котельной'),3);
 assert.equal(lib.score('Введено одностороннее движение на Старом мосту'),2);
 // Candidate scoring is broad; final utility geography is independently enforced with the private catalog.
 assert.equal(lib.score('Отключение воды в Трусовском районе на ул. Таганская'),2);
 assert.equal(lib.score('Плановое отключение: Советский район Астрахани'),2);
 assert.equal(lib.score('Ежедневный оперативный прогноз: риск ДТП в Советском районе'),0);
 assert.equal(lib.score('В Этажерке пройдёт семейный праздник'),3);
 assert.equal(lib.score('Турнир на стадионе Колосова'),3);
});
test('HTML parsers retain relevant table row and times, not unrelated addresses or navigation',()=>{
 const source=lib.SOURCES.find(s=>s.id==='power');
 const html=`<div class="views-row"><span class="date-create">2/12/2026 16:46</span><div class="views-field-title"><a href="/content/one">Плановые отключения на 03.12.2026</a></div><div class="views-field-body"><table><tr><td>09:00</td><td>18:00</td><td>ул. 1-я Котельная, 4</td></tr><tr><td>11:00</td><td>12:00</td><td>ул. Таганская, 1</td></tr></table></div></div>`;
 const docs=lib.parseSource(source,html,now);assert.equal(docs.length,1);assert.match(docs[0].body,/С 09:00 до 18:00/);assert.doesNotMatch(docs[0].body,/Таганская/);assert.equal(docs[0].url,'https://www.astrgorod.ru/content/one');
 assert.equal(lib.safeUrl('https://evil.example/x',source.url),null);
 assert.equal(lib.safeUrl('javascript:alert(1)',source.url),null);
});
test('water parser keeps separate outage and restoration records; archive updates replace same URL',()=>{
 const source=lib.SOURCES.find(s=>s.id==='water');
 const html=['Отключение','Возобновлено'].map(h=>`<div><h2>${h}</h2><div class="display-block">Опубликовано 03.12.2026</div><div class="m-t-20">${h} водоснабжение по ул. 1-я Котельная, 4.</div></div>`).join('');
 const docs=lib.parseSource(source,html,now);assert.equal(docs.length,2);assert.notEqual(docs[0].id,docs[1].id);
 const changed={...docs[0],body:'Новый текст'};assert.equal(lib.mergeDocs(docs,[changed],now).find(d=>d.id===changed.id).body,'Новый текст');
});
test('editor rejects invented facts, URLs, IDs, overlong and rewritten quotes',()=>{
 const body='С 09:00 до 18:00 отключено электричество по ул. 1-я Котельная, дом 4.';
 const docs=[{id:'one',body,url:'https://www.astrgorod.ru/content/x',primary:true}];
 const item={id:'one',quote:body,category:'электричество'};
 assert.equal(lib.selectQuotes({items:[item]},docs).length,1);
 for(const patch of [{id:'invented'},{quote:'Завтра отключат весь Советский район, до 20:00.'},{category:'реклама'}])assert.throws(()=>lib.selectQuotes({items:[{...item,...patch}]},docs));
 assert.throws(()=>lib.selectQuotes({items:[item,item]},docs));
});
test('render: fresh/stale station, midnight difference, model attribution, missing sources and safe fallback',()=>{
 const day='2026-12-03',station={valid:true,measured_at:now.toISOString(),temperature:-2,humidity:78},night={temperature:2,measured_at:day+'T00:00:00+04:00'};
 const forecast={daily:{time:[day],temperature_2m_max:[1],precipitation_probability_max:[80],wind_speed_10m_max:[9]},hourly:{time:[day+'T00:00',day+'T09:00'],pressure_msl:[1015,1010]}};
 const health=lib.SOURCES.map(s=>({...s,ok:true}));
 const text=lib.renderBulletin({day,station,night,forecast,items:[],health,editorMode:'ai',now});
 assert.match(text,/За ночь похолодало на 4/);assert.match(text,/Давление по модели/);assert.match(text,/важных объявлений.*нет/);assert.ok(text.length<=2000);assert.doesNotMatch(text,/без ЧП|пробки 0 баллов|пос[её]лок/i);
 assert.doesNotMatch(text,/Пробки сейчас|yandex|Open-Meteo|open-meteo\.com/);
 const fail=lib.renderBulletin({day,station:{...station,measured_at:'2026-12-02T00:00:00Z'},items:[],health:[{ok:false}],editorMode:'fallback',now});
 assert.match(fail,/Свежих показаний станции пока нет/);assert.doesNotMatch(fail,/не найдено/);assert.match(fail,/Редактор недоступен/);
});
