import {randomBytes,randomInt,randomUUID} from 'node:crypto';
import {apply,digest} from './room.mjs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const profiles=['Pedro','Ronaldo','Gustavo'];
const lifespan=30*86400;
const cookieName='bloom_mobile';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const denied=()=>fail(403,'Acesso não permitido.');
const expired=()=>fail(401,'Pareie este celular novamente.');
const invalid=()=>fail(400,'Confira os dados enviados.');
const stale=()=>fail(409,'Os dados mudaram. Confira e tente novamente.');
const requestId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
const deviceKey=(secret,token)=>digest(secret+':mobile:'+token);

const series=[
 ['Mario Kart',/mario kart/],['Donkey Kong',/donkey kong|diddy kong/],['Super Mario',/\bmario\b|luigi|yoshi/],
 ['The Legend of Zelda',/zelda/],['Pokémon',/pokemon/],['Sonic',/\bsonic\b/],['Kirby',/kirby/],
 ['Metroid',/metroid/],['Super Smash Bros.',/smash bros/],['Mega Man',/mega ?man|rockman/],
 ['Final Fantasy',/final fantasy/],['Persona',/persona/],['Street Fighter',/street fighter/],
 ['Castlevania',/castlevania/],['Resident Evil',/resident evil|biohazard/],['F-Zero',/f-zero/],
 ['Crash Bandicoot',/crash bandicoot|crash team racing/],['Mortal Kombat',/mortal kombat/],
 ['Dragon Ball',/dragon ?ball/],['Metal Gear',/metal gear/],['Bomberman',/bomberman/],
 ['Pac-Man',/pac[- ]?man/],['Fire Emblem',/fire emblem/],['Tekken',/tekken/],['Tony Hawk',/tony hawk/]
];
export function franchise(title){
 const name=title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 return series.find(([,match])=>match.test(name))?.[0];
}

export function rotateDevices(s,secret){
 if(!s.mobile||!secret)return;
 const generation=digest('generation:'+secret);
 if(s.mobile.generation!==generation){
  s.mobile.devices=[];
  delete s.mobile.code;
  s.mobile.generation=generation;
 }
}

export function identifyPhone(state,headers,secret,now){
 const token=headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 if(!secret||!token||!/^[a-f0-9]{64}$/.test(token))expired();
 const key=deviceKey(secret,token);
 const device=state.mobile?.devices.find(d=>d.key===key&&d.expiresAt>now);
 if(!device)expired();
 return device;
}

function privateState(s,device,hub){
 const library=s.mobile.people[device.profile];
 const {id,revision,closed}=s.room;
 return {profile:device.profile,device:device.name,expiresAt:device.expiresAt,
  favorites:library.favorites,history:library.history.slice(0,100),totalSeconds:library.totalSeconds,
  room:{id,revision,closed},...(hub&&device.profile==='Pedro'?{savesUrl:hub+'/jogos#saves'}:{})};
}
function currentCode(s,now){
 const c=s.mobile?.code;
 return c&&now<c.expiresAt&&s.sessions.some(x=>x.until>now&&x.key===c.issuer)?c:null;
}
export function devices(s,auth,now){
 if(!auth.manager)denied();
 const list=s.mobile?.devices??[];
 return {profiles,active:currentCode(s,now)?.issuer===auth.session,
  devices:list.filter(d=>d.expiresAt>now).map(({id,profile,name,expiresAt})=>({id,profile,name,expiresAt}))};
}
export function mobileRead(s,route,auth,config){
 const {now,secret,headers,hub}=config;
 if(route==='devices')return devices(s,auth,now);
 const device=identifyPhone(s,headers,secret,now);
 if(route==='me')return privateState(s,device,hub);
 if(route==='games'){
  if(device.profile!==headers['x-bloom-profile'])expired();
  return config.catalog;
 }
 fail(404,'Página indisponível.');
}

function issueCode(s,body,auth,{origin,now,secret}){
 if(!profiles.includes(body.profile))invalid();
 const code=String(randomInt(1000000)).padStart(6,'0'),expiresAt=now+120000;
 s.mobile.code={hash:digest(secret+':pin:'+code),issuer:auth.session,expiresAt,profile:body.profile,tries:5};
 let qr=null;
 try{
  const qrSvg=require('./qr.cjs');
  qr='data:image/svg+xml;base64,'+Buffer.from(qrSvg(origin+'/mobile/#pair='+code)).toString('base64');
 }catch{ /* O pareamento também aceita o número digitado. */ }
 return {data:{code,expiresAt,qr}};
}

function pairPhone(s,body,config){
 const {now,secret,headers,hub}=config;
 const code=currentCode(s,now);
 const name=typeof body.name==='string'?body.name.trim().normalize('NFC'):'';
 if(!name||name.length>32||/[<>\u0000-\u001f]/.test(name))invalid();
 if(!code||typeof body.code!=='string'||!/^\d{6}$/.test(body.code)||code.hash!==digest(secret+':pin:'+body.code)){
  if(!code)invalid();
  // Publicar também a tentativa inválida. O limite pertence ao código, não ao IP.
  if(!--code.tries)delete s.mobile.code;
  return {status:400,data:{error:'Código inválido ou expirado.'}};
 }
 const {profile}=code;
 delete s.mobile.code;
 let previous;
 if(headers.cookie){
  try{previous=identifyPhone(s,headers,secret,now);}catch(e){if(e.status!==401)throw e;}
 }
 const m=s.mobile;
 m.devices=m.devices.filter(d=>d!==previous&&d.expiresAt>now);
 if(m.devices.length>=16)fail(409,'Revogue um aparelho antes de parear outro.');
 const raw=randomBytes(32).toString('hex');
 const device={id:randomUUID(),profile,name,key:deviceKey(secret,raw),expiresAt:now+lifespan*1000};
 m.devices.push(device);
 m.people[profile]??={favorites:[],history:[],totalSeconds:0};
 return {data:privateState(s,device,hub),cookie:cookie(raw,lifespan)};
}
function cookie(value,age){
 return cookieName+'='+value+'; Max-Age='+age+'; HttpOnly; Secure; SameSite=Strict; Path=/mobile/api/';
}

function command(s,body,device,{now,context}){
 const {action,gameId,seconds,requestId:id,roomId,revision}=body;
 if(!['favorite','session','suggest','enqueue','clear'].includes(action))denied();
 if(action!=='clear'&&!context.games.has(gameId))invalid();
 const library=s.mobile.people[device.profile];
 if(action==='favorite'){
  if(typeof body.value!=='boolean')invalid();
  const ids=new Set(library.favorites);
  if(body.value)ids.add(gameId);else ids.delete(gameId);
  library.favorites=[...ids];
  return;
 }
 if(!requestId(id))invalid();
 if(action==='session'){
  if(!Number.isInteger(seconds)||seconds<1||seconds>86400)invalid();
  const last=library.history.find(item=>item.id===id);
  if(last){
   if(last.gameId!==gameId||last.seconds!==seconds)stale();
   return;
  }
  if(library.history.length>=10000)fail(409,'Histórico cheio. Nenhuma partida foi removida.');
  library.history.unshift({id,gameId,seconds,at:now});
  library.totalSeconds+=seconds;
  return;
 }
 // O telefone não recebe privilégios do anfitrião. Traduzir somente os três comandos acima.
 if(s.room.id!==roomId||s.room.closed)stale();
 const request=digest(device.id+':'+id).slice(0,32);
 const remote={action:action==='enqueue'?'enqueue':'select',value:action==='clear'?null:gameId,roomId,revision,requestId:request};
 apply(s,{host:true,phone:device.id},remote,context,now);
}

export function mobileWrite(s,route,body,auth,config){
 const {now,secret,headers,hub}=config;
 if(!secret)denied();
 s.mobile??={devices:[],people:{}};
 rotateDevices(s,secret);
 if(route==='pair')return pairPhone(s,body,config);
 if(['code','revoke','cancel'].includes(route)){
  if(!auth.manager)denied();
  if(route==='code')return issueCode(s,body,auth,config);
  if(route==='cancel'){
   if(s.mobile.code?.issuer===auth.session)delete s.mobile.code;
  }else{
   if(!s.mobile.devices.some(d=>d.id===body.id))stale();
   s.mobile.devices=s.mobile.devices.filter(d=>d.id!==body.id);
  }
  return {status:204};
 }
 const device=identifyPhone(s,headers,secret,now);
 if(headers['x-bloom-profile']!==device.profile)expired();
 if(route==='logout'){
  s.mobile.devices=s.mobile.devices.filter(d=>d!==device);
  return {status:204,cookie:cookie('',0)};
 }
 if(route!=='action')denied();
 command(s,body,device,config);
 return {data:privateState(s,device,hub)};
}
