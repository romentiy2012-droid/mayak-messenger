// Клетка — число 0..99: строка * 10 + столбец. Сервер проверяет флот независимо.
export const FLEET = [4,3,3,2,2,2,1,1,1,1];
export const LETTERS = ['А','Б','В','Г','Д','Е','Ж','З','И','К'];
export const coordinate = cell => LETTERS[cell % 10] + (Math.floor(cell / 10) + 1);
export function shipAt(cell, length, vertical) {
  const x=cell%10,y=Math.floor(cell/10);
  if(cell<0||cell>99||(vertical?y:x)+length>10)return null;
  return Array.from({length},(_,i)=>cell+i*(vertical?10:1));
}
export function canPlace(ships, cells) {
  return !!cells && cells.every(a=>ships.every(ship=>ship.every(b=>Math.abs(a%10-b%10)>1||Math.abs(Math.floor(a/10)-Math.floor(b/10))>1)));
}
export function randomFleet(random=Math.random) {
  for(let attempt=0;attempt<200;attempt++) {
    const fleet=[];
    for(const length of FLEET) {
      const choices=[];
      for(let c=0;c<100;c++)for(const vertical of [false,true]){const cells=shipAt(c,length,vertical);if(canPlace(fleet,cells))choices.push(cells);}
      if(!choices.length)break;
      fleet.push(choices[Math.floor(random()*choices.length)]);
    }
    if(fleet.length===10)return fleet;
  }
  throw Error('Не удалось расставить флот. Нажми «Случайно» ещё раз.');
}
export function remaining(fleet, shots) {
  const hits=new Set(shots.filter(s=>s.result!=='miss').map(s=>s.cell));
  return fleet.filter(ship=>ship.some(c=>!hits.has(c))).map(ship=>ship.length);
}
export function moveAim(cell, dx, dy) {
  return Math.max(0,Math.min(9,Math.floor(cell/10)+dy))*10+Math.max(0,Math.min(9,cell%10+dx));
}
