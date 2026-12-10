// Чистая логика времени/темы/графиков — независимо от настроек часового пояса телефона.
export const WEATHER_WINDOWS=[30,60,180,360,720,1440];
export const WEATHER_LABELS=['30 мин','1 ч','3 ч','6 ч','12 ч','24 ч'];
// Измерения 1.6.x: температура была средним двух AHT; влажность оставалась со старого.
// Границы подтверждены серверной историей и первым реальным пакетом возврата 1.5.0.
export const AVERAGED_TEMPERATURE_INTERVAL=[Date.parse('2026-12-09T16:37:05Z'),Date.parse('2026-12-10T07:20:53Z')];
export function oldSensorHistory(data){return (Array.isArray(data)?data:[]).map(p=>{const t=Date.parse(p.time);return t>=AVERAGED_TEMPERATURE_INTERVAL[0]&&t<AVERAGED_TEMPERATURE_INTERVAL[1]?{...p,temperature:null}:p;});}
const localDay=seconds=>new Date((seconds+14400)*1000).toISOString().slice(0,10);
export function stationNight(now,weather){
 const seconds=now/1000;
 for(let i=0;i<2;i++)if(Number.isFinite(weather?.sunrise?.[i])&&Number.isFinite(weather?.sunset?.[i])&&weather.sunset[i]>weather.sunrise[i]&&localDay(weather.sunrise[i])===localDay(seconds))return seconds<weather.sunrise[i]||seconds>=weather.sunset[i];
 const h=new Date(now+14400000).getUTCHours();return h<7||h>=19;
}
export function stationTime(now){
 const d=new Date(now+14400000),pad=v=>String(v).padStart(2,'0');
 const hours=pad(d.getUTCHours()),minutes=pad(d.getUTCMinutes()),seconds=pad(d.getUTCSeconds());
 return {hours,minutes,seconds,clock:hours+':'+minutes,clockSeconds:hours+':'+minutes+':'+seconds,date:['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][d.getUTCDay()]+', '+pad(d.getUTCDate())+'.'+pad(d.getUTCMonth()+1)+'.'+d.getUTCFullYear()};
}
export function validChannel(v,key){return typeof v==='number'&&Number.isFinite(v)&&(key==='humidity'?v>=0&&v<=100:key==='pressure_mmhg'?v>=200&&v<=900:v>=-50&&v<=150);}
export function channelValid(d,key){const flag=key==='temperature'?'temperature_valid':key==='humidity'?'humidity_valid':'pressure_valid';return !!d&&(d[flag]??(key==='pressure_mmhg'?false:d.sensor_valid))===true&&validChannel(d[key],key);}
export function series(data,now,minutes,key=null){const cutoff=now-minutes*60000;return (Array.isArray(data)?data:[]).filter(p=>Number.isFinite(Date.parse(p.time))&&Date.parse(p.time)>=cutoff&&Date.parse(p.time)<=now+60000&&(key?validChannel(p[key],key):validChannel(p.temperature,'temperature')&&validChannel(p.humidity,'humidity'))).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));}
export function chartScale(points,key){const values=points.map(p=>p[key]).filter(v=>validChannel(v,key));if(!values.length)return {low:0,high:1};const low=Math.min(...values),high=Math.max(...values),range=Math.max(key==='humidity'?5:1,high-low),mid=(low+high)/2;return key==='humidity'?{low:Math.max(0,mid-range*.65),high:Math.min(100,mid+range*.65)}:{low:mid-range*.65,high:mid+range*.65};}
export function chartPath(points,key,now,minutes,scale){let previous=0,out='';for(const p of points){if(!validChannel(p[key],key)){previous=0;continue;}const t=Date.parse(p.time);let x=Math.max(48,Math.min(592,48+(t-(now-minutes*60000))/(minutes*60000)*544)),y=Math.max(31,Math.min(151,151-(p[key]-scale.low)/(scale.high-scale.low)*120));out+=(previous&&t-previous<=90000?'L':'M')+x.toFixed(2)+' '+y.toFixed(2);previous=t;}return out;}
export function weatherName(code){
 if(code===0)return 'Ясно';if(code===1)return 'Преимущественно ясно';if(code===2)return 'Переменная облачность';if(code===3)return 'Пасмурно';
 if(code===45||code===48)return 'Туман';if(code>=95)return 'Гроза';if((code>=71&&code<=77)||code===85||code===86)return 'Снег';if(code>=80&&code<=82)return 'Ливень';if(code>=51&&code<=67)return 'Дождь';return 'Нет описания';
}
