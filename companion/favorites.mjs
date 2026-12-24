/** Favoritos iguais em todos os aparelhos. Vale sempre a mudança mais recente de cada jogo. */
const profiles=['Pedro','Ronaldo','Gustavo'];
const maxChanges=2000;
// Jogos de loja não estão no catálogo da casa: o próprio identificador já é único.
const storeId=/^(?:xbox|ps5|switch|pick)-[A-Za-z0-9-]{1,80}$/;
/** Consoles que o app do Xbox chama por outro nome. */
const xboxNames={'Nintendo (NES)':'NES','Nintendo Wii':'Wii','Nintendo GameCube':'GameCube','PlayStation Portable':'PSP','PlayStation':'PS1','Sega Dreamcast':'Dreamcast'};
const invalid=()=>{throw Object.assign(new Error('Confira os dados enviados.'),{status:400});};
const deviceMobile=()=>({devices:[],people:{}});

/** Liga o mesmo jogo aos nomes que cada aparelho usa: identificador do Hub ou arquivo do Xbox. */
export function gameIndex(catalog){
 const byRef=new Map(),games=new Map();
 for(const {id,hub,system,versions=[]} of catalog){
  const files=versions.map(name=>(xboxNames[system]??system)+'|'+name);
  games.set(id,{id:hub??id,files});
  for(const ref of [id,hub,...files])if(ref&&!byRef.has(ref))byRef.set(ref,id);
 }
 return {
  key:ref=>byRef.get(ref)??(storeId.test(ref)?ref:null),
  describe:key=>games.get(key)??{id:key,files:[]}
 };
}

export function mark(library,key,value,at){
 const marks=library.marks??=Object.fromEntries(library.favorites.map(id=>[id,{value:true,at:1}]));
 if(marks[key]&&marks[key].at>=at)return;
 marks[key]={value,at};
 library.favorites=library.favorites.filter(id=>id!==key);
 if(value)library.favorites.push(key);
}

const avatarName=/^[^\p{Cc}<>]{1,40}$/u;
/** O ícone de cada pessoa também é um só. Vale o nome dele, porque cada aparelho guarda as próprias imagens. */
export function syncAvatars(state,sent={},now){
 if(!sent||typeof sent!=='object'||Array.isArray(sent))invalid();
 const {people}=state.mobile??=deviceMobile();
 for(const [profile,avatar] of Object.entries(sent)){
  if(!profiles.includes(profile)||typeof avatar?.name!=='string'||!avatarName.test(avatar.name)||!Number.isSafeInteger(avatar.at)||avatar.at<1)invalid();
  const person=people[profile]??={favorites:[],history:[],totalSeconds:0},at=Math.min(avatar.at,now);
  if(!person.avatar||person.avatar.at<at)person.avatar={name:avatar.name,at};
 }
 return Object.fromEntries(profiles.filter(profile=>people[profile]?.avatar).map(profile=>[profile,people[profile].avatar]));
}

export function syncFavorites(state,{profile,changes},index,now){
 if(!profiles.includes(profile)||!Array.isArray(changes)||changes.length>maxChanges)invalid();
 const {people}=state.mobile??=deviceMobile();
 const library=people[profile]??={favorites:[],history:[],totalSeconds:0};
 const unknown=[];
 for(const change of changes){
  if(typeof change?.game!=='string'||typeof change.value!=='boolean'||!Number.isSafeInteger(change.at)||change.at<1)invalid();
  const key=index.key(change.game);
  // Um jogo que só existe naquele aparelho continua favorito lá, sem atrapalhar os outros.
  // O relógio adiantado de um aparelho não pode vencer todas as mudanças futuras.
  if(!key)unknown.push(change.game);
  else mark(library,key,change.value,Math.min(change.at,now));
 }
 return {profile,favorites:library.favorites.map(index.describe),unknown};
}
