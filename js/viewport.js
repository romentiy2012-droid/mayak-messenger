// Высота чата и прокрутка ленты; подстройка под клавиатуру телефона.
import {$} from './core.js';

export function scrollBottom() {const node = $('messages-scroll'); node.scrollTop = node.scrollHeight;}
export function nearBottom() {const node = $('messages-scroll'); return node.scrollHeight - node.scrollTop - node.clientHeight < 130;}

// Прокручиваем только окно: scrollIntoView может сдвинуть весь экран iPhone.
export function revealDialogFocus() {
  const layer = $('dialog-layer'), field = document.activeElement;
  if(layer.hidden || !layer.contains(field)) return;
  if(!field.matches('input,textarea,select') && !field.isContentEditable) return;
  const card = layer.querySelector('.dialog-card'), box = card.getBoundingClientRect(), rect = field.getBoundingClientRect();
  const top = box.top + 16, bottom = box.bottom - 16;
  if(rect.top < top || rect.height > bottom - top) card.scrollTop += rect.top - top;
  else if(rect.bottom > bottom) card.scrollTop += rect.bottom - bottom;
}

// iOS при открытии клавиатуры не сжимает страницу, а сдвигает видимую область:
// сдвиг сбрасывается, а чат подгоняется под видимую область по высоте и положению,
// иначе над клавиатурой остаётся пустота.
export function adjustViewport() {
  const root = document.documentElement, view = window.visualViewport, chat = !$('chat').hidden;
  // Диалог живёт поверх чата и должен учитывать клавиатуру отдельно, в том числе в альбомной ориентации.
  const height = (view?.height || window.innerHeight) + 'px', top = Math.max(0, view?.offsetTop || 0) + 'px';
  const changed = root.style.getPropertyValue('--dialog-height') !== height || root.style.getPropertyValue('--dialog-top') !== top;
  if(changed) {
    root.style.setProperty('--dialog-height', height);
    root.style.setProperty('--dialog-top', top);
  }
  if(changed) revealDialogFocus();
  root.classList.toggle('chat-open', chat && window.innerWidth <= 760);
  // Safari сам сдвигает visualViewport для поля в диалоге. Сброс прокрутки
  // чата здесь запускает обратный сдвиг и новый scroll — окно начинает прыгать.
  if(!$('dialog-layer').hidden || $('viewer-layer')?.hidden === false) return;
  if(!view || !chat || window.innerWidth > 760) {root.style.removeProperty('--app-height'); root.style.removeProperty('--app-top'); return;}
  // offsetTop относится к visualViewport, это не прокрутка документа.
  // Его сброс на каждом scroll Safari создаёт обратные события во время жеста.
  if($('expression-panel')?.hidden !== false && $('message-form').contains(document.activeElement) && (window.scrollX || window.scrollY)) window.scrollTo(0,0);
  const scroll = $('messages-scroll'), atBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
  const heightChanged = root.style.getPropertyValue('--app-height') !== height;
  if(heightChanged) root.style.setProperty('--app-height', height);
  if(root.style.getPropertyValue('--app-top') !== top) root.style.setProperty('--app-top', top);
  if(atBottom && heightChanged) scrollBottom();
}
// iOS не всегда присылает событие, когда клавиатура убирается сама (например, на время записи голосового):
// чат остаётся высотой «с клавиатурой», а внизу пустота. Раз в полсекунды сверяем высоту с видимой областью.
export function watchViewport() {
  setInterval(() => {
    const view = window.visualViewport;
    if(!view || document.hidden) return;
    const style = document.documentElement.style;
    const dialogChanged = Math.abs(parseFloat(style.getPropertyValue('--dialog-height')) - view.height) >= 2 || Math.abs(parseFloat(style.getPropertyValue('--dialog-top')) - view.offsetTop) >= 2;
    const chatChanged = !$('chat').hidden && window.innerWidth <= 760 && !(Math.abs(parseFloat(style.getPropertyValue('--app-height')) - view.height) < 2);
    if(dialogChanged || chatChanged) adjustViewport();
  }, 500);
}
// Клавиатура выезжает около полусекунды, а события iOS приходят не всегда — подстраиваемся каждый кадр.
let followUntil = 0;
export function followViewport(duration) {
  const running = followUntil > Date.now();
  followUntil = Date.now() + duration;
  if(running) return;
  (function step() {adjustViewport(); if(Date.now() < followUntil) requestAnimationFrame(step);})();
}
