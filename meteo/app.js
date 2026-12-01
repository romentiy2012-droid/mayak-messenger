import {startDashboard} from './dashboard.js';
import {initInstall} from './install.js';
const boot=document.getElementById('boot-status');
try{
 startDashboard();boot.remove();
 initInstall();
 if('serviceWorker' in navigator){
  const wasControlled=!!navigator.serviceWorker.controller;
  let reloading=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(wasControlled&&!reloading){reloading=true;location.reload();}});
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(()=>{});
 }
}catch{boot.textContent='Не удалось открыть экран. Обновите страницу при подключённом интернете.';}
