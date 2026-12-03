// Geography is supplied by the private service-only claim context, never shipped to browsers.
export const isUtility=(s:string)=>/водоснабж|водоотведен|хвс|гвс|газоснабж|отопл|отключ[^.]{0,40}(?:вод|газ|свет|электр|тепл)|(?:вод|газ|свет|электр|тепл)[^.]{0,40}(?:отключ|приостанов|прекращ|восстанов)|электроснабж|теплоснабж/.test(normalize(s));
const normalize=(s:string)=>String(s||'').toLowerCase().replace(/ё/g,'е').replace(/адм\.?(?=\s|нахим)/g,'адмирала ').replace(/базжонов/g,'безжонов').replace(/(\d+)\s*-?\s*(?:ая|ой|ый|ий|я|й|ю|го)(?=\s)/g,'$1').replace(/\s+/g,' ');
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function namePattern(name:string){
 const words=normalize(name).split(' ').filter(x=>!['улица','ул.','переулок','пер.','проезд','реки','адмирала'].includes(x));
 const parts=words.map(w=>/^\d+$/.test(w)?escape(w):escape(w.replace(/(?:ская|ский|ского|ской|овая|овый|ная|ной|ный|ного|ова|ева|ина|ая|ой|ий|ый)$/,''))+'[а-я]*');
 return new RegExp('(?<![а-я0-9])'+parts.join('[\\s.-]*')+'(?![а-я0-9])','g');
}
const houseKey=(s:string)=>normalize(s).replace(/(?:корпус|корп\.?|строение|стр\.?)\s*/g,'к').replace(/[\s«»"']/g,'');
function mentionsHouse(tail:string,known:string){
 const key=houseKey(known);const numbers=[...tail.matchAll(/(?<![а-я\d])(\d+[а-я]?(?:\s*\/\s*\d+[а-я]?)?(?:\s*(?:к\.?|корп\.?|корпус)\s*\d+[а-я]?)?)(?![а-я\d])/g)].map(m=>houseKey(m[1]));
 if(numbers.includes(key))return true;
 const n=Number(key.match(/^\d+/)?.[0]);
 return [...tail.matchAll(/(?:дома?\s*)?(\d+)\s*[-–—]\s*(\d+)/g)].some(m=>n>=+m[1]&&n<=+m[2]&&(!/нечетн/.test(tail)||n%2===1)&&(!/(?<!не)четн/.test(tail)||n%2===0));
}
export function utilityInArea(value:string,area:any):boolean{
 if(!area?.streets?.length||!area?.houses)return false; // no area is never permission to use a broad street guess
 const t=normalize(value);
 if(/(?:вс[еяю]|весь|всем|полн[а-я]*|целиком)\s+(?:левобережн[а-я]*\s+част[а-я]*|советск[а-я]*\s+район[а-я]*|астрахан[а-я]*|город[а-я]*)/.test(t)||/общегородск[а-я]*\s+отключ/.test(t))return true;
 const hits:any[]=[];
 for(const street of area.streets){for(const m of t.matchAll(namePattern(street.name))){
  // Avoid matching "Литейная улица" against a numbered lane or another numbered street.
  if(!/\d/.test(street.name)&&/\d\s*$/.test(t.slice(Math.max(0,m.index!-5),m.index)))continue;
  hits.push({street,start:m.index,end:m.index!+m[0].length});
 }}
 hits.sort((a,b)=>a.start-b.start||b.end-a.end);
 const unique=hits.filter((h,i)=>!hits.slice(0,i).some(p=>h.start>=p.start&&h.end<=p.end));
 for(let i=0;i<unique.length;i++){
  const h=unique[i],raw=t.slice(h.end,Math.min(unique[i+1]?.start??t.length,h.end+450));
  // Only the address immediately following the street, never event dates, phone numbers or another paragraph.
  const unit='\\d+[а-я]?(?:\\s*/\\s*\\d+[а-я]?)?(?:\\s*(?:к\\.?|корп\\.?|корпус)\\s*\\d+[а-я]?)?(?:\\s*[-–—]\\s*\\d+[а-я]?)?';
  const tail=raw.match(new RegExp('^\\s*[,.:]?\\s*(?:дома?\\s*|д\\.\\s*|№\\s*)?('+unit+'(?:\\s*,\\s*(?:д\\.\\s*)?'+unit+')*)'))?.[1]||'';
  const houses=area.houses[h.street.name];
  const hasNumbers=/\d/.test(tail);
  if(houses?.inside?.some((n:string)=>mentionsHouse(tail,n)))return true;
  if(hasNumbers)continue; // unknown/outside house: don't widen it to the whole street
  if(!h.street.partial)return true;
  if(/вся\s+улиц|по\s+всей\s+улиц|целиком/.test(t.slice(Math.max(0,h.start-30),h.end+30)))return true;
 }
 for(const estate of area.estates||[]){
  if(new RegExp('(?:снт|ст|с/т|садов[а-я]*\\s+товариществ[а-я]*)\\s*[«"“]?'+escape(normalize(estate))+'(?=[»"”\\s,.]|$)').test(t))return true;
 }
 return false;
}
function sharedHazard(doc:any){
 const t=normalize(doc.title+' '+doc.body);
 return /штормов[а-я]* предупрежден|ракетн[а-я]* опасност|опасност[а-я\s]*атаки|эвакуац|бпла/.test(t)||/экстренн[а-я]* предупрежден/.test(t)&&/порыв[а-я\s]*ветр|сильн[а-я\s]*ветер|наводнен|подтоплен/.test(t);
}
export function eligibleDocument(doc:any,area:any){return sharedHazard(doc)||!isUtility(doc.title+' '+doc.body)||utilityInArea(doc.title+' '+doc.body,area);}
export function eligibleItem(item:any,area:any){
 if(item.category==='предупреждение'&&sharedHazard(item.doc))return true;
 const utility=['вода','электричество','газ'].includes(item.category)||isUtility(item.doc.title+' '+item.doc.body)||isUtility(item.quote);
 return !utility||utilityInArea(item.quote,area);
}
