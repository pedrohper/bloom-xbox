/** Conquistas do RetroAchievements do dono da casa, ligadas aos jogos do catálogo. */
const address='https://retroachievements.org/API/API_GetUserCompletionProgress.php';
const pageSize=500,maxPages=10,timeout=20000;
/** ConsoleID do RetroAchievements → consoles do catálogo. Game Boy e Game Boy Color dividem a mesma estante. */
const consoles={1:'Mega Drive',2:'Nintendo 64',3:'Super Nintendo',4:'Game Boy Color',5:'Game Boy Advance',6:'Game Boy Color',7:'Nintendo (NES)',11:'Master System',
 12:'PlayStation',16:'Nintendo GameCube',18:'Nintendo DS',19:'Nintendo Wii',21:'PlayStation 2',40:'Sega Dreamcast',41:'PlayStation Portable'};

/** Mesmo jogo, ordem diferente: "Legend of Zelda, The - Ocarina" e "The Legend of Zelda: Ocarina". */
const titleKey=title=>title.normalize('NFD').replace(/[\u0300-\u036f'’]/g,'').toLowerCase().replace(/legend of/g,' ')
 .split(/[^a-z0-9]+/).filter(word=>word&&!['the','a','an'].includes(word)).sort().join(' ');
const count=value=>Number.isSafeInteger(value)&&value>=0;

export async function readAchievements({user,key},ask=fetch){
 const games=[];
 for(let page=0;page<maxPages;page++){
  const query=new URLSearchParams({u:user,y:key,c:pageSize,o:page*pageSize});
  const response=await ask(address+'?'+query,{signal:AbortSignal.timeout(timeout),redirect:'error'});
  // O endereço leva a chave: o erro não pode citá-lo.
  if(!response.ok)throw Error('RetroAchievements respondeu '+response.status);
  const {Results:results,Total:total}=await response.json();
  if(!Array.isArray(results))throw Error('Resposta inesperada do RetroAchievements');
  games.push(...results);
  if(!results.length||games.length>=total)break;
 }
 return games;
}
/** Identificador do catálogo → {won,total}. Hacks e coleções extras não valem pelo jogo original. */
export function matchAchievements(games,catalog){
 const byTitle=new Map(catalog.map(({id,system,title})=>[system+'|'+titleKey(title),id])),found=new Map();
 for(const {Title:title,ConsoleID:consoleId,NumAwarded:won,MaxPossible:total} of games){
  if(typeof title!=='string'||/^~|\[subset/i.test(title)||!count(won)||!count(total)||!won||won>total)continue;
  const id=title.split('|').map(name=>byTitle.get(consoles[consoleId]+'|'+titleKey(name))).find(Boolean);
  if(id)found.set(id,{won,total});
 }
 return found;
}
