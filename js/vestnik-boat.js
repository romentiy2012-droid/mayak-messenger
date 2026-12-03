// Парусник последнего утреннего выпуска. Данные и права доступа проверяет сервер.
let activeRow=null,teardown=null;
export function syncBulletinBoat(list){
 const row=[...list.querySelectorAll('[data-vestnik="morning"]')].at(-1)||null;
 if(activeRow===row)return;
 if(teardown)teardown();activeRow=row;teardown=row?mount(row):null;
}
const NS='http://www.w3.org/2000/svg';
const motion=matchMedia('(prefers-reduced-motion: reduce)');
let reduced=motion.matches;
const el=(n,at,parent)=>{const e=document.createElementNS(NS,n);for(const k in at)e.setAttribute(k,at[k]);if(parent)parent.appendChild(e);return e;};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const ease=t=>t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;

function mount(row){
 const bubble=row.querySelector('.message-bubble');
 if(!bubble)return ()=>{};
 row.classList.add('boat-host');
 const layer=document.createElement('div');layer.className='boat-layer';
 const svg=el('svg',{class:'boat-svg',xmlns:NS},layer);row.appendChild(layer);layer.setAttribute('aria-hidden','true');
 const defs=el('defs',{},svg);
 const wood=el('linearGradient',{id:'bw',x1:0,y1:0,x2:0,y2:1},defs);
 el('stop',{offset:0,'stop-color':'#b0653a'},wood);el('stop',{offset:1,'stop-color':'#7c4322'},wood);
 const sail=el('linearGradient',{id:'bs',x1:0,y1:0,x2:1,y2:1},defs);
 el('stop',{offset:0,'stop-color':'#fffdf4'},sail);el('stop',{offset:1,'stop-color':'#e8e2cf'},sail);
 let G=null,O=null,raf=0,ro=null;
 function measure(){
  const rr=row.getBoundingClientRect(),br=bubble.getBoundingClientRect();
  G={x:br.left-rr.left,y:br.top-rr.top,w:br.width,h:br.height};
  O={x:G.x-14,y:G.y-74};
  const W=G.w+28,H=86;
  layer.style.left=O.x+'px';layer.style.top=O.y+'px';layer.style.width=W+'px';layer.style.height=H+'px';
  svg.setAttribute('viewBox','0 0 '+W+' '+H);svg.setAttribute('width',W);svg.setAttribute('height',H);
 }
 const rippleG=el('g',{},svg);
 const ripples=[0,1,2].map(i=>el('path',{d:'M'+(-24+i*4)+' '+(3+i*2)+' Q0 '+(6+i*2)+' '+(24-i*4)+' '+(3+i*2),fill:'none',stroke:'#7fb6a8','stroke-width':1.4,'stroke-linecap':'round',opacity:.5},rippleG));
 const boatG=el('g',{class:'boat-body'},svg);
 const hullG=el('g',{},boatG);
 el('path',{d:'M-26 -10 Q-24 0 -14 2 L14 2 Q24 0 26 -10 Z',fill:'url(#bw)',stroke:'#5f3319','stroke-width':1.6},hullG);
 el('path',{d:'M-24 -8 L24 -8',stroke:'#f3e2c3','stroke-width':2,'stroke-linecap':'round'},hullG);
 [-8,0,8].forEach(cx=>el('circle',{cx,cy:-4,r:1.6,fill:'#f3e2c3'},hullG));
 el('path',{d:'M0 -10 L0 -46',stroke:'#5f3319','stroke-width':2,'stroke-linecap':'round'},boatG);
 const mainSail=el('path',{d:'M-2 -44 Q-20 -30 -22 -12 L-2 -12 Z',fill:'url(#bs)',stroke:'#b9b09a','stroke-width':1.2},boatG);
 const jib=el('path',{d:'M2 -40 Q16 -26 20 -12 L2 -12 Z',fill:'#fbf7ea',stroke:'#b9b09a','stroke-width':1.2},boatG);
 const flag=el('path',{d:'M0 -46 L11 -43 L0 -40 Z',fill:'#d9534f',stroke:'#a83c38','stroke-width':1},boatG);
 const puff=el('circle',{cx:24,cy:-2,r:3,fill:'#cfe6dd',opacity:0},boatG);
 layer.addEventListener('pointerdown',e=>{e.stopPropagation();tapAt=performance.now();});

 let x=0,dir=1,dirCur=1,phase='pause',pt=0,from=0,to=0,tapAt=-1e9;
 const XL=()=>G.x+30, XR=()=>G.x+G.w-30;
 function startLeg(){from=x;to=dir>0?XR():XL();phase='sail';pt=0;}
 function frame(now){
  if(!row.isConnected){dispose();return;}
  const t=now/1000,dt=Math.min(.05,(now-(frame.last||now))/1000);frame.last=now;
  const tapping=now-tapAt<1200;
  pt+=dt;
  if(phase==='sail'){const u=clamp(pt/6,0,1);x=from+(to-from)*ease(u);
   if(u>=1){phase='turn';pt=0;}}
  else if(phase==='turn'){const u=clamp(pt/.6,0,1);dirCur=dir*Math.cos(Math.PI*u);
   if(u>=1){dir=-dir;dirCur=dir;phase='pause';pt=0;}}
  else if(phase==='pause'){dirCur=dir;if(pt>=1.2)startLeg();}
  const bob=Math.sin(t*2)*1.5+(phase==='turn'?2*Math.sin(Math.PI*clamp(pt/.6,0,1)):0);
  const rock=Math.sin(t*1.7)*(tapping?7:3);
  x=clamp(x,XL(),XR());
  const y=G.y+bob;
  boatG.setAttribute('transform','translate('+(x-O.x).toFixed(2)+' '+(y-O.y).toFixed(2)+') rotate('+rock.toFixed(2)+') scale('+dirCur.toFixed(3)+' 1)');
  mainSail.setAttribute('transform','skewX('+(Math.sin(t*2.3)*2).toFixed(2)+')');
  jib.setAttribute('transform','skewX('+(Math.sin(t*2.3+1)*2).toFixed(2)+')');
  flag.setAttribute('transform','rotate('+(Math.sin(t*(tapping?14:5))* (tapping?14:6)).toFixed(2)+' 0 -46)');
  ripples.forEach((r,i)=>{r.setAttribute('opacity',(0.25+0.3*Math.abs(Math.sin(t*1.5+i))).toFixed(2));
   r.setAttribute('transform','translate('+(x-O.x).toFixed(2)+' '+(G.y+2-O.y).toFixed(2)+') scale('+(1+0.08*Math.sin(t*2+i)).toFixed(3)+' 1)');});
  if(tapping){const u=clamp((now-tapAt)/1200,0,1);
   puff.setAttribute('opacity',(0.7*(1-u)).toFixed(2));puff.setAttribute('r',(3+10*u).toFixed(1));}
  else puff.setAttribute('opacity',0);
  layer.dataset.x=x.toFixed(1);layer.dataset.dir=dirCur.toFixed(2);layer.dataset.phase=phase;layer.dataset.tap=tapping?'1':'0';
  if(!reduced)raf=requestAnimationFrame(frame);
 }
 measure();
 x=XL();dir=1;dirCur=1;phase='pause';pt=0.6;
 ro=new ResizeObserver(()=>measure());ro.observe(bubble);
 addEventListener('resize',measure);
 let onScreen=true,disposed=false;
 const resume=()=>{cancelAnimationFrame(raf);frame.last=0;if(!disposed&&!document.hidden&&onScreen&&!reduced)raf=requestAnimationFrame(frame);};
 const visible=new IntersectionObserver(entries=>{onScreen=entries[0].isIntersecting;resume();});visible.observe(row);
 const changeMotion=()=>{reduced=motion.matches;if(reduced){cancelAnimationFrame(raf);boatG.setAttribute('transform','translate('+(XL()-O.x)+' '+(G.y-O.y)+')');layer.dataset.phase='reduced-static';}else resume();};
 document.addEventListener('visibilitychange',resume);motion.addEventListener('change',changeMotion);
 function dispose(){if(disposed)return;disposed=true;cancelAnimationFrame(raf);ro.disconnect();visible.disconnect();removeEventListener('resize',measure);document.removeEventListener('visibilitychange',resume);motion.removeEventListener('change',changeMotion);layer.remove();row.classList.remove('boat-host');}
 changeMotion();
 return dispose;
}
