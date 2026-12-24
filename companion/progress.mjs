/** Tempo de jogo, nota e andamento iguais em todos os aparelhos. */
const stages=['Quero jogar','Jogando','Zerado'];
const maxGames=1000,maxDevices=20,maxSeconds=1e9;
const deviceName=/^[a-z0-9-]{8,40}$/;
const invalid=()=>{throw Object.assign(new Error('Confira os dados enviados.'),{status:400});};
const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const count=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max;
const accepts={stage:value=>value===null||stages.includes(value),rating:value=>count(value,5)};

/** Cada aparelho tem o próprio contador, que só cresce: somar nunca conta a mesma partida duas vezes. */
function addTime(game,device,seconds){
 const devices=game.devices??={};
 if(!Object.hasOwn(devices,device)&&Object.keys(devices).length>=maxDevices)return;
 devices[device]=Math.max(Object.hasOwn(devices,device)?devices[device]:0,seconds);
}
/** Vale a marca mais recente. Um relógio adiantado não pode vencer todas as próximas. */
function setMark(game,field,{value,at},now){
 const when=Math.min(at,now);
 if(!game[field]||game[field].at<when)game[field]={value,at:when};
}

/** achievements: identificador do jogo → {won,total}, só para quem tem conta no RetroAchievements. */
export function syncProgress(state,profile,sent,index,now,achievements=new Map()){
 const {device,played={},marks=[]}=isObject(sent)?sent:invalid();
 if(!deviceName.test(device)||!isObject(played)||!Array.isArray(marks)||Object.keys(played).length+marks.length>maxGames)invalid();
 const games=state.mobile.people[profile].progress??={},unknown=[];
 const gameFor=ref=>{
  const key=index.key(ref);
  if(!key)unknown.push(ref);
  return key&&(games[key]??={});
 };
 for(const [ref,seconds] of Object.entries(played)){
  if(!count(seconds,maxSeconds))invalid();
  const game=gameFor(ref);
  if(game)addTime(game,device,seconds);
 }
 for(const mark of marks){
  if(typeof mark?.game!=='string')invalid();
  const fields=Object.keys(accepts).filter(field=>mark[field]!==undefined);
  for(const field of fields)if(!isObject(mark[field])||!accepts[field](mark[field].value)||!Number.isSafeInteger(mark[field].at)||mark[field].at<1)invalid();
  const game=gameFor(mark.game);
  if(game)for(const field of fields)setMark(game,field,mark[field],now);
 }
 return {unknown,games:[...new Set([...Object.keys(games),...achievements.keys()])].map(key=>[key,games[key]??{}]).map(([key,{devices={},stage,rating}])=>({
  ...index.describe(key),stage,rating,achievements:achievements.get(key),
  others:Object.entries(devices).reduce((total,[name,seconds])=>name===device?total:total+seconds,0)
 }))};
}
