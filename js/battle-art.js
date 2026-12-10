import {element as el} from './core.js';
import {FLEET} from './battle-model.js';

// Векторный корпус растягивается вместе с клетками, без растровой рамки по палубам.
export function shipSVG(length,profile=false) {
  if(profile)return `<svg viewBox="0 0 100 32" aria-hidden="true"><path fill="currentColor" d="M2 23h92l-9 8H12zM17 18h50l8 5H11zM34 10h20v8H29zM39 6h7v5h-7zM44 0h2v9h-2zM60 14h9v4h-9zM8 19h12v3H8zM73 19h15v3H73z"/><path stroke="currentColor" stroke-width="2" d="M18 18v-5m61 6v-6M33 8h24"/></svg>`;
  const w=length*80;
  return `<svg viewBox="0 0 ${w} 80" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="h${length}" x2="0" y2="1"><stop stop-color="#9ba9a4"/><stop offset=".35" stop-color="#3f5659"/><stop offset=".65" stop-color="#20363c"/><stop offset="1" stop-color="#64817d"/></linearGradient></defs><path d="M10 19 Q${w*.66} 0 ${w-7} 40 Q${w*.66} 80 10 61 Q0 40 10 19Z" fill="#041b20" stroke="#83c9c2" stroke-width="2"/><path d="M14 23 Q${w*.64} 7 ${w-15} 40 Q${w*.64} 73 14 57Z" fill="url(#h${length})" stroke="#91aaa1" stroke-width="1"/><path d="M22 29H${w*.7}M22 51H${w*.7}" stroke="#b2bbb0" opacity=".4"/><rect x="${w*.32}" y="25" width="${w*.27}" height="30" rx="6" fill="#233a40" stroke="#a0aaa0"/><rect x="${w*.39}" y="30" width="${w*.12}" height="20" rx="3" fill="#7e9088"/><path d="M${w*.43} 30V17m-7 5h14" stroke="#b1c6b8" stroke-width="2"/><circle cx="${w*.73}" cy="40" r="8" fill="#6c7d73" stroke="#bdc6b2"/><path d="M${w*.73} 38H${w*.87}m-${w*.14} 4H${w*.87}" stroke="#bec6ae" stroke-width="3"/>${length>1?`<circle cx="${w*.19}" cy="40" r="7" fill="#788b7f" stroke="#a3b8a5"/><path d="M${w*.19} 40H${w*.08}" stroke="#bdc6b2" stroke-width="3"/>`:''}</svg>`;
}
export function fleetIcons(lengths) {
  const line=el('span','battle-fleet-icons'),left=[...lengths];
  for(const n of FLEET){const i=left.indexOf(n),alive=i>=0;if(alive)left.splice(i,1);
    const ship=el('span','battle-fleet-ship'+(alive?'':' is-sunk'));ship.style.setProperty('--ship-length',n);
    ship.innerHTML=shipSVG(n,true);ship.setAttribute('role','img');ship.setAttribute('aria-label',`${n} палубы · ${alive?'в строю':'потоплен'}`);ship.title=ship.getAttribute('aria-label');line.append(ship);
  }
  line.setAttribute('aria-label',`В строю: ${lengths.length} из 10`);return line;
}
export function addShipSilhouettes(ocean,ships,sunk=false) {
  const layer=el('div','battle-ship-layer');layer.setAttribute('aria-hidden','true');
  for(const cells of ships){if(!cells?.length)continue;const first=Math.min(...cells),vertical=cells.length>1&&Math.abs(cells[1]-cells[0])===10;
    const slot=el('div','battle-ship-slot'+(sunk?' is-sunk':''));slot.dataset.length=cells.length;
    slot.style.left=(first%10*10)+'%';slot.style.top=(Math.floor(first/10)*10)+'%';slot.style.width=(vertical?10:cells.length*10)+'%';slot.style.height=(vertical?cells.length*10:10)+'%';
    const body=el('div','battle-ship-body');body.innerHTML=shipSVG(cells.length);if(vertical){body.style.width=(cells.length*100)+'%';body.style.height=(100/cells.length)+'%';body.style.transform='translate(-50%,-50%) rotate(90deg)';}
    slot.append(body);layer.append(slot);
  }
  ocean.append(layer);
}
