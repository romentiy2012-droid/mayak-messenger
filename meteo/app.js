import {startDashboard} from './dashboard.js';
const boot=document.getElementById('boot-status'),help=document.getElementById('install-help');
let installPrompt=null;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
function installed(){document.getElementById('meteo-install').hidden=true;}
try{
 startDashboard();boot.remove();
 const install=document.getElementById('meteo-install');
 install.addEventListener('click',async()=>{
  if(installPrompt){const prompt=installPrompt;installPrompt=null;try{await prompt.prompt();const choice=await prompt.userChoice;if(choice.outcome==='accepted')installed();}catch{help.showModal();}}
  else help.showModal();
 });
 document.getElementById('install-close').addEventListener('click',()=>help.close());
 window.addEventListener('appinstalled',installed);
 if(matchMedia('(display-mode: standalone)').matches||navigator.standalone)installed();
 if('serviceWorker' in navigator){
  const wasControlled=!!navigator.serviceWorker.controller;
  let reloading=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(wasControlled&&!reloading){reloading=true;location.reload();}});
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(()=>{});
 }
}catch{boot.textContent='Не удалось открыть экран. Обновите страницу при подключённом интернете.';}
