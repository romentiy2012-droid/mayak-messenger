// Предложение установки: нижний баннер и кнопка в шапке. Монитор не блокируется.
const DAY=86400000,LATER_KEY='meteo-install-later';
const store={
 get(key){try{return localStorage.getItem(key);}catch{return null;}},
 set(key,value){try{localStorage.setItem(key,value);}catch{}}
};
export function initInstall(){
 const header=document.getElementById('meteo-install'),banner=document.getElementById('install-banner'),help=document.getElementById('install-help');
 const accept=document.getElementById('install-banner-accept'),later=document.getElementById('install-banner-later');
 const standalone=matchMedia('(display-mode: standalone)');
 let installPrompt=null,prompting=false,done=false,laterUntil=0;
 // Установленность доказывают только фактический standalone и принятие в текущем сеансе:
 // постоянный флаг пережил бы удаление приложения и заблокировал повторную установку.
 const isInstalled=()=>done||standalone.matches||navigator.standalone===true;
 // Отсрочка живёт и в памяти: недоступное хранилище не отменяет «Позже» в текущем сеансе.
 function snoozed(){
  if(Date.now()<laterUntil)return true;
  const t=Number(store.get(LATER_KEY));
  return Number.isFinite(t)&&t>0&&t<=Date.now()&&Date.now()-t<DAY;
 }
 function update(){
  const installed=isInstalled();
  header.hidden=installed;
  banner.hidden=installed||snoozed()||document.hidden;
 }
 function installed(){
  done=true;
  // Для следующего обычного запуска принятие — лишь суточная отсрочка баннера, кнопка шапки остаётся.
  laterUntil=Date.now()+DAY;
  store.set(LATER_KEY,String(Date.now()));
  const focusInside=banner.contains(document.activeElement);
  update();
  if(focusInside){const screen=document.getElementById('meteo-screen');if(screen){screen.tabIndex=-1;screen.focus({preventScroll:true});}}
 }
 function showHelp(){if(!help.open)help.showModal();}
 async function install(){
  if(prompting||isInstalled())return;
  if(!installPrompt){showHelp();return;}
  // Событие одноразовое: забираем его до await, повторный клик не вызовет prompt повторно.
  const prompt=installPrompt;installPrompt=null;prompting=true;accept.disabled=true;header.disabled=true;
  let failed=false;
  try{
   await prompt.prompt();
   const choice=await prompt.userChoice;
   if(choice?.outcome==='accepted'){installed();return;}
  }catch{failed=true;}
  finally{prompting=false;accept.disabled=false;header.disabled=false;}
  if(failed)showHelp();
 }
 header.addEventListener('click',install);
 accept.addEventListener('click',install);
 later.addEventListener('click',()=>{
  laterUntil=Date.now()+DAY;
  store.set(LATER_KEY,String(Date.now()));
  const focusInside=banner.contains(document.activeElement);
  update();
  if(focusInside&&!header.hidden)header.focus({preventScroll:true});
 });
 document.getElementById('install-close').addEventListener('click',()=>help.close());
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;update();});
 window.addEventListener('appinstalled',installed);
 document.addEventListener('visibilitychange',update);
 standalone.addEventListener?.('change',update);
 update();
}
