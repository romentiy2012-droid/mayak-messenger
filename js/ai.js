// Окно ИИ-помощника: отдельный диалог, ответы не попадают в переписку и не сохраняются на устройстве.
// История живёт в памяти текущего входа (не более 8 реплик) и стирается при выходе/смене аккаунта.
// nonce одноразовый: после сетевого сбоя повтор того же вопроса отправляется с тем же nonce,
// и сервер вернёт понятный конфликт, если попытка уже учтена (ответ получен или расход неизвестен).
// Новая явная попытка пользователя получает новый nonce и учитывается квотами.
import {api, state, element, problem} from './core.js';

const MAX_TURN=4000, SEND_HISTORY=4, KEEP_ITEMS=8;
const threads=new Map();
let generation=0;
// Открытое окно одно; поздний callback обновляет именно его, а не закрытый DOM.
let activeRender=null;
function forgetThreads(){
 for(const thread of threads.values())thread.controller?.abort();
 threads.clear();generation++;
}
// showJoin диспетчерит это событие при выходе: чужая история не должна пережить смену аккаунта.
document.addEventListener('mayak-context-changed',forgetThreads);

export function aiWindow(content){
 const user=state.user;
 if(!user)return ()=>{};
 const uid=user.id;
 if(!threads.has(uid))threads.set(uid,{items:[],busy:false,controller:null,retry:null,pending:null,error:''});
 const thread=threads.get(uid);
 let closed=false, remaining=null;

 content.appendChild(element('p','about-note','Вопрос уходит через сервер Маяка в Google Gemini. Ответ виден только в этом окне и не отправляется в переписку. Не передавайте пароли, коды приглашений и личные данные участников.'));
 const quotaNode=element('p','ai-quota');quotaNode.setAttribute('role','status');content.appendChild(quotaNode);
 const log=element('div','ai-log');log.setAttribute('role','log');log.setAttribute('aria-live','polite');log.setAttribute('aria-label','Диалог с помощником');content.appendChild(log);
 const errorNode=element('p','form-error');errorNode.setAttribute('role','alert');content.appendChild(errorNode);
 const form=element('form','ai-form');
 const input=element('textarea','ai-input');input.rows=2;input.maxLength=4000;input.placeholder='Спросите что-нибудь…';input.setAttribute('aria-label','Вопрос ИИ');
 const send=element('button','primary-button ai-send','Спросить');send.type='submit';
 form.appendChild(input);form.appendChild(send);content.appendChild(form);
 content.appendChild(element('p','about-note','История диалога хранится в памяти до выхода из аккаунта. Лимит — 50 вопросов в день на участника.'));
 // Незавершённый вопрос переживает закрытие окна: повторное открытие возвращает его в поле.
 if(thread.pending)input.value=thread.pending;

 function quota(){quotaNode.textContent=remaining===null?'':'Осталось вопросов сегодня: '+remaining;}
 function render(){
  if(closed||!log.isConnected)return;
  log.replaceChildren();
  if(!thread.items.length)log.appendChild(element('p','ai-empty','Задайте первый вопрос: попросите объяснить что-нибудь, придумать идею или помочь с текстом.'));
  for(const item of thread.items){
   const node=element('div','ai-turn ai-'+item.role);
   node.appendChild(element('span','ai-role',item.role==='user'?'Вы':'Помощник'));
   node.appendChild(element('p','ai-text',item.text));
   if(item.truncated)node.appendChild(element('small','ai-note','Ответ сокращён лимитом длины.'));
   log.appendChild(node);
  }
  log.scrollTop=log.scrollHeight;
  errorNode.textContent=thread.error||'';
  input.disabled=thread.busy;send.disabled=thread.busy;
  send.textContent=thread.busy?'Думаю…':'Спросить';
  log.setAttribute('aria-busy',String(thread.busy));
 }
 const refresh=()=>render();
 activeRender=refresh;
 // Терминальный reset style.css делает фон любого диалога прозрачным (specificity выше правил темы).
// Для окна ИИ фон восстанавливаем inline-important только на время его жизни и убираем при закрытии.
 const layer=document.getElementById('dialog-layer'),card=layer&&layer.querySelector('.dialog-card');
 const savedBackgrounds=[];
 if(document.documentElement.dataset.skin==='terminal'&&layer&&card){
  for(const [node,value] of [[layer,'rgba(0,0,0,.92)'],[card,'var(--t-bg)']]){
   savedBackgrounds.push([node,node.style.getPropertyValue('background-color'),node.style.getPropertyPriority('background-color')]);
   node.style.setProperty('background-color',value,'important');
  }
 }
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const question=input.value.trim();
  if(!question||thread.busy)return;
  if(state.user?.id!==uid){errorNode.textContent='Вход изменился. Откройте помощника заново.';return;}
  const gen=generation;
  const nonce=thread.retry&&thread.retry.question===question?thread.retry.nonce:crypto.randomUUID();
  const controller=new AbortController();thread.controller=controller;
  thread.busy=true;thread.pending=question;thread.error='';activeRender?.();
  try{
   const result=await api('ai',{method:'POST',signal:controller.signal,body:JSON.stringify({
    question,nonce,
    // Контекст согласован с контрактом Edge: не более 4 turn по 4000 символов.
    history:thread.items.slice(-SEND_HISTORY).map(item=>({role:item.role,text:item.text.slice(0,MAX_TURN)}))
   })});
   // Поздний ответ после выхода или смены аккаунта не показываем и не сохраняем.
   if(gen!==generation||state.user?.id!==uid)return;
   thread.items.push({role:'user',text:question},{role:'model',text:String(result.answer||''),truncated:!!result.truncated});
   if(thread.items.length>KEEP_ITEMS)thread.items.splice(0,thread.items.length-KEEP_ITEMS);
   thread.busy=false;thread.controller=null;thread.retry=null;thread.pending=null;thread.error='';input.value='';
   if(Number.isInteger(result.remaining))remaining=result.remaining;
   activeRender?.();quota();
  }catch(error){
   if(gen!==generation||state.user?.id!==uid)return;
   thread.busy=false;thread.controller=null;
   // Сетевой сбой: ответ мог быть получен сервером. Повтор того же вопроса пойдёт с тем же nonce.
   thread.retry=error.status?null:{question,nonce};
   thread.error=problem(error);activeRender?.();
  }
 });
 input.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();form.requestSubmit();}
 });
 api('ai-status').then(result=>{
  if(closed||state.user?.id!==uid)return;
  remaining=Number(result.remaining);quota();
 }).catch(()=>{});
 render();
 return ()=>{
  closed=true;if(activeRender===refresh)activeRender=null;
  for(const [node,value,priority] of savedBackgrounds){
   if(value)node.style.setProperty('background-color',value,priority||'');
   else node.style.removeProperty('background-color');
  }
 };
}
