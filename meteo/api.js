import {API_URL,PUBLISHABLE_KEY} from './config.js';
export async function readWeather(minutes){
 if(![30,60,180,360,720,1440].includes(minutes))throw Error('Неверный период');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  const response=await fetch(API_URL,{method:'POST',headers:{apikey:PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({p_minutes:minutes}),credentials:'omit',cache:'no-store',signal:controller.signal,referrerPolicy:'no-referrer'});
  if(!response.ok){const error=new Error('Не удалось получить показания');error.status=response.status;throw error;}
  return await response.json();
 }finally{clearTimeout(timer);}
}
