const {test}=require('node:test'),assert=require('node:assert/strict');
const {utilityInArea,eligibleDocument,eligibleItem}=require('./vestnik-helper.cjs')('area');
const area={streets:[{name:'улица Адмирала Нахимова',partial:true},{name:'1-я Котельная улица',partial:false},{name:'улица Безжонова',partial:true},{name:'улица Александрова',partial:false}],houses:{'улица Адмирала Нахимова':{inside:['54','56А','100'],outside:['235Д']},'1-я Котельная улица':{inside:['4','4А'],outside:[]},'улица Безжонова':{inside:['78'],outside:['120']},'улица Александрова':{inside:['9А'],outside:[]}},estates:['Связист']};
test('utility area: exact houses, suffixes, ranges, ordinal variants and areas above first Kotelnaya',()=>{
 for(const s of ['Отключение воды: ул. Адм.Нахимова, д.54.','Отключение газа на 1-й Котельной, 4А.','Отключено электричество: Безжонова, 70–80.','Отключение воды: Александрова, 9А.','Водоснабжение отключено в СНТ «Связист».','Отключение воды: весь Советский район Астрахани.'])assert.equal(utilityInArea(s,area),true,s);
 for(const s of ['Отключение воды: Нахимова, 235Д.','Отключение воды: Нахимова, 999. С 04.12.2026 09:00.','Отключение воды: Безжонова, 120.','Отключение воды: Советский район, Таганская, 1.','Отключение воды: Нахимова.','Отключение воды: 11-я Котельная, 4.'])assert.equal(utilityInArea(s,area),false,s);
 assert.equal(utilityInArea('Отключение воды: 1-я Котельная, 4.',null),false);
 assert.equal(utilityInArea('Отключение воды: Нахимова, 54.',area),true);
 assert.equal(eligibleDocument({title:'Старый мост',body:'Введено ограничение движения'},area),true);
 assert.equal(eligibleDocument({title:'Отключение воды',body:'В Трусовском районе на Таганской, 1'},area),false);
 const doc={title:'Отключение ХВС',body:'Адмирала Нахимова, 54; Таганская, 1.'};
 assert.equal(eligibleItem({doc,category:'вода',quote:'Работы выполняются по адресу: Таганская, 1.'},area),false);
 assert.equal(eligibleItem({doc,category:'предупреждение',quote:'Работы выполняются по адресу: Таганская, 1.'},area),false);
 assert.equal(eligibleItem({doc,category:'вода',quote:'Работы выполняются по адресу: Адмирала Нахимова, 54.'},area),true);
 const storm={title:'Штормовое предупреждение',body:'В Астраханской области ожидаются сильный ветер и нарушения электроснабжения.'};
 assert.equal(eligibleDocument(storm,area),true);
 assert.equal(eligibleItem({doc:storm,category:'предупреждение',quote:storm.body},area),true);
});
