import {randomInt} from 'node:crypto';
export function shuffle(values) {
  const a=[...values];
  for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
export function bracket(names,maxLength=40) {
  if (!Array.isArray(names)||names.length<2||names.length>16) throw Error('Escolha de 2 a 16 participantes.');
  const a=names.map(x=>String(x).trim());
  if (a.some(n=>!n||n.length>maxLength)||new Set(a.map(n=>n.toLowerCase())).size!==a.length)throw Error('Confira os nomes repetidos ou vazios.');
  const order=shuffle(a),free=2**Math.ceil(Math.log2(a.length))-a.length;
  return {round:1,next:order.splice(0,free),waiting:order,results:[]};
}
export function advance(t, index) {
  if (!t||t.waiting.length<2||![0,1].includes(index))throw Error('Partida indisponível.');
  const pair=t.waiting.splice(0,2),winner=pair[index];
  t.results.push({pair,winner,round:t.round});t.next.push(winner);
  if(!t.waiting.length){
    if(t.next.length===1)t.champion=t.next[0];
    else {t.waiting=t.next;t.next=[];t.round++;}
  }
  return winner;
}
// Everyone who plays ends up in a result, so finished tournaments from older files work too.
export function entrants(t) {
  if(!t?.champion)throw Error('Termine o torneio atual.');
  return [...new Set(t.results.flatMap(r=>r.pair))];
}
export function deadline(seconds,now) {
  if(seconds===undefined||seconds===null||seconds===0)return null;
  if(!Number.isInteger(seconds)||seconds<15||seconds>3600)throw Error('Escolha um tempo entre 15 segundos e 1 hora.');
  return now+seconds*1000;
}
export const expired=(poll,now)=>poll.closed||Boolean(poll.endsAt)&&now>=poll.endsAt;
export const crown=(list,t,at)=>[{id:t.id,name:t.champion,players:t.results.length+1,at},...list].slice(0,50);
