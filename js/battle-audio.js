// Синтез звука локально: аудиофайлы и сетевые запросы не нужны.
import {prefs} from './core.js';
let audio, voices=[];
export const battleSoundEnabled=()=>prefs.get('battle.sound','1')==='1';
export function stopBattleSound(){for(const v of voices){try{v.stop();}catch{}}voices=[];}
export function toggleBattleSound(){const value=!battleSoundEnabled();prefs.set('battle.sound',value?'1':'0');if(!value)stopBattleSound();else unlockBattleSound();return value;}
export function unlockBattleSound(){
 if(!battleSoundEnabled())return;
 try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;audio||=new Audio();audio.resume().catch(()=>{});}catch{}
}
function tone(frequency,start,duration,volume=.07,end=frequency){
 if(!audio||audio.state!=='running')return;
 const o=audio.createOscillator(),gain=audio.createGain(),at=audio.currentTime+start;
 o.type='sine';o.frequency.setValueAtTime(frequency,at);o.frequency.exponentialRampToValueAtTime(end,at+duration);
 gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(volume,at+.012);gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
 o.connect(gain);gain.connect(audio.destination);voices.push(o);o.onended=()=>{voices=voices.filter(v=>v!==o);o.disconnect();gain.disconnect();};o.start(at);o.stop(at+duration+.01);
}
export function battleSound(kind){
 if(!battleSoundEnabled()||document.hidden)return;
 unlockBattleSound();
 if(kind==='sonar'){for(let i=0;i<3;i++)tone(960,i*.22,.16,.045,700);return;}
 if(kind==='miss'){tone(400,0,.26,.1,65);tone(170,.12,.3,.045,48);return;}
 const duration=kind==='sunk'?1:.55;
 if(audio?.state==='running'){
  const buffer=audio.createBuffer(1,Math.ceil(audio.sampleRate*duration),audio.sampleRate),samples=buffer.getChannelData(0);
  for(let i=0;i<samples.length;i++)samples[i]=(Math.random()*2-1)*Math.pow(1-i/samples.length,2);
  const noise=audio.createBufferSource(),filter=audio.createBiquadFilter(),gain=audio.createGain();noise.buffer=buffer;filter.type='lowpass';filter.frequency.value=kind==='sunk'?800:1400;gain.gain.value=.19;
  noise.connect(filter);filter.connect(gain);gain.connect(audio.destination);voices.push(noise);noise.onended=()=>{voices=voices.filter(v=>v!==noise);noise.disconnect();filter.disconnect();gain.disconnect();};noise.start();
 }
 tone(110,0,duration,.13,30);
}
