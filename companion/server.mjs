import http from 'node:http';
import https from 'node:https';
import {rotateDevices,identifyPhone,mobileRead,mobileWrite,franchise} from './mobile.mjs';
import {gameIndex,syncAvatars,syncFavorites} from './favorites.mjs';
import {syncProgress} from './progress.mjs';
import {currentSuggestion,suggest} from './suggestion.mjs';
import {matchAchievements,readAchievements} from './achievements.mjs';
import {mobileFile} from './pwa.mjs';
import fs from 'node:fs';
import {join} from 'node:path';
import {apply,authorize,digest,init,pair,snapshot} from './room.mjs';
const root=process.env.BLOOM_DATA,ip=process.env.BLOOM_IP,port=Number(process.env.BLOOM_PORT||8197);
if(!root||!ip||ip!=='127.0.0.1'&&!/^192\.168\.\d{1,3}\.\d{1,3}$/.test(ip))throw Error('Configure o endereço da rede de casa.');
const tlsPort=Number(process.env.BLOOM_TLS_PORT||0);
if(process.env.BLOOM_TLS_PORT&&(!Number.isInteger(tlsPort)||tlsPort<1||tlsPort>65535||tlsPort===port))throw Error('Porta TLS inválida.');
const managementFile=join(root,'management-key');
const management=fs.existsSync(managementFile)?fs.readFileSync(managementFile,'utf8').trim():null;
const hub=process.env.BLOOM_HUB_ORIGIN;
if(hub&&(!hub.startsWith('https://')||new URL(hub).origin!==hub))throw Error('Origem do Hub inválida.');
const secret=fs.readFileSync(join(root,'pairing-key'),'utf8').trim();
if(secret.length<32||management!==null&&(management.length<32||management===secret))throw Error('Configuração de anfitrião inválida.');
const gameKey=g=>JSON.stringify([g.system,g.title]);
const catalog=JSON.parse(fs.readFileSync(join(root,'catalog.json'))).map(({title,system,players,hub,versions})=>({
 title,system,players,hub,versions,id:digest(gameKey({title,system})).slice(0,32)
}));
const favoriteGames=gameIndex(catalog);
// Chave só dos favoritos: um aparelho com ela não organiza a sala nem lê a biblioteca.
const favoritesFile=join(root,'favorites-key');
const favoritesKey=fs.existsSync(favoritesFile)?fs.readFileSync(favoritesFile,'utf8').trim():null;
if(favoritesKey!==null&&(favoritesKey.length<32||[secret,management].includes(favoritesKey)))throw Error('Chave dos favoritos inválida.');
// Opcional: {"profile","user","key"} da conta do RetroAchievements. Sem o arquivo, ninguém consulta nada.
const achievementsFile=join(root,'retroachievements.json');
const achievements={profile:null,games:new Map()};
async function refreshAchievements(){
 if(!fs.existsSync(achievementsFile))return;
 try{
  const account=JSON.parse(fs.readFileSync(achievementsFile,'utf8'));
  achievements.games=matchAchievements(await readAchievements(account),catalog);
  achievements.profile=account.profile;
 }catch(error){console.error('[conquistas]',error instanceof SyntaxError?'arquivo inválido':error.message);}
}
void refreshAchievements();
setInterval(refreshAchievements,30*60000).unref();
const context={pool:catalog.filter(g=>g.players>=2),games:new Map(catalog.map(g=>[g.id,g]))};
const filename=join(root,'party.json');
function persist(draft){
 const tmp=filename+'.new';
 const fd=fs.openSync(tmp,'w',0o600);
 try{
  fs.fchmodSync(fd,0o600);
  fs.writeFileSync(fd,JSON.stringify(draft));
  fs.fsyncSync(fd);
 }finally{fs.closeSync(fd);}
 fs.renameSync(tmp,filename);
}
const saved=fs.existsSync(filename)?JSON.parse(fs.readFileSync(filename)):null;
const bootstrap=!saved?.room;
let state=init(saved,context.pool,Date.now());
rotateDevices(state,management);
if(bootstrap)persist(state);
const limits=new Map();
setInterval(()=>limits.clear(),60000).unref();
const artDir=join(root,'art'),covers=new Map();
try {
 for(const g of JSON.parse(fs.readFileSync(join(artDir,'index.json'),'utf8'))){
  if(Number.isSafeInteger(g.id)&&g.id>0&&fs.existsSync(join(artDir,g.id+'.webp')))covers.set(gameKey(g),g.id);
 }
} catch { covers.clear(); }
const mobile=catalog.map(({hub,versions,...g})=>({...g,art:covers.get(gameKey(g))}));
const library=mobile.map(g=>({...g,franchise:franchise(g.title)}));
const indexedArt=new Set(mobile.map(g=>g.art).filter(Boolean));
async function favorites(req,send){
 if(!favoritesKey||digest(req.headers.authorization??'')!==digest('Bearer '+favoritesKey))return send(403,{});
 if(req.method!=='POST'||req.headers['content-type']!=='application/json')return send(400,{});
 try{
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>262144)return send(413,{});chunks.push(chunk);}
  const body=JSON.parse(Buffer.concat(chunks).toString());
  if(!body||typeof body!=='object')return send(400,{});
  const draft=structuredClone(state),now=Date.now(),result={...syncFavorites(draft,body,favoriteGames,now),avatars:syncAvatars(draft,body.avatars,now)};
  // Quem ainda usa a versão anterior do app não manda progresso nem espera por ele.
  if(body.progress!==undefined){
   result.progress=syncProgress(draft,body.profile,body.progress,favoriteGames,now,achievements.profile===body.profile?achievements.games:undefined);
   if(body.suggest!==undefined)suggest(draft,{profile:body.profile,device:body.progress.device,game:body.suggest},favoriteGames,now);
   result.suggestion=currentSuggestion(draft,favoriteGames,now);
  }
  if(JSON.stringify(draft)!==JSON.stringify(state)){
   try{persist(draft);}catch{return send(503,{});}
   state=draft;
  }
  send(200,result);
 }catch(e){send(e.status||400,{});}
}
async function handle(req,res){
 const tls=!!req.socket.encrypted;
 const {origin,host}=new URL((tls?'https':'http')+'://'+ip+':'+(tls?tlsPort:port));
 const trusted=tls||(!tlsPort&&ip==='127.0.0.1');
 const owner=trusted?management:null;
 const send=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj));};
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
 res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 const remote=req.socket.remoteAddress;
 if(!remote.startsWith(ip.slice(0,ip.lastIndexOf('.')+1))||req.headers.host!==host)return send(403,{});
 const path=req.url;
 if(path==='/favorites')return favorites(req,send);
 const route=/^\/mobile\/api\/([a-z]+)$/.exec(path)?.[1];
 const phoneImage=/^\/mobile\/api\/art\/([1-9]\d{0,8})$/.exec(path);
 const config=now=>({now,headers:req.headers,origin,secret:owner,hub,catalog:library,context});
 if((route||phoneImage)&&!trusted)return send(403,{error:'Use HTTPS para acessar a biblioteca privada.'});
 if(!tls&&tlsPort&&req.headers.authorization)return send(403,{error:'Use o endereço HTTPS para organizar.'});
 if(req.method==='GET'){
  const now=Date.now(),auth=authorize(state,req.headers,secret,now,owner);
  if(mobileFile(path,res))return;
  try{
   if(route)return send(200,mobileRead(state,route,auth,config(now)));
   if(phoneImage)identifyPhone(state,req.headers,owner,now);
  }catch(e){return send(e.status||400,{error:e.status?e.message:'Dados inválidos.'});}
  if(path==='/state'||path==='/screen')return send(200,snapshot(state,auth,now,path==='/screen'));
  if((path==='/games'||/^\/art\/\d+$/.test(path))&&!auth.host)return send(403,{});
  if(path.startsWith('/archive/')){
   if(!auth.host)return send(403,{});
   const archive=state.archives.find(x=>x.id===path.slice(9));
   if(!archive)return send(404,{});
   const {id,at,ranking,history,champions}=archive;
   return send(200,{id,at,ranking,history,champions});
  }
  if(path==='/games')return send(200,mobile);
  const image=phoneImage||/^\/art\/([1-9]\d{0,8})$/.exec(path);
  if(image&&indexedArt.has(Number(image[1]))){
    const file=fs.createReadStream(join(artDir,image[1]+'.webp'));
    file.on('error',()=>res.headersSent?res.destroy():send(404,{}));
    file.once('open',()=>{
      res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'private, no-store'});
      file.pipe(res);
    });
    return;
  }
  const mime=new Map([['/','text/html'],['/party.css','text/css'],['/party.js','text/javascript']]).get(path);
  if(!mime)return send(404,{});
  res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'});
  return res.end(fs.readFileSync(new URL(path==='/'?'./index.html':'.'+path,import.meta.url)));
 }
 if((!route&&path!=='/action')||req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403,{});
 limits.set(remote,(limits.get(remote)||0)+1);
 if(limits.get(remote)>100)return send(429,{error:'Aguarde um minuto.'});
 try{
  let body='';req.setEncoding('utf8');
  for await(const chunk of req){body+=chunk;if(body.length>2048)return send(413,{});}
  const command=JSON.parse(body);
  if(!command||typeof command!=='object'||Array.isArray(command)||(!route&&typeof command.action!=='string'))return send(400,{});
  const now=Date.now(),auth=authorize(state,req.headers,secret,now,owner);
  // Nenhum await entre a comparação da revisão e a publicação da cópia persistida.
  const draft=structuredClone(state);
  if(route){
   const result=mobileWrite(draft,route,command,auth,config(now));
   try{persist(draft);}
   catch{return send(503,{error:'Alteração não salva. Confira a conexão e tente novamente.'});}
   state=draft;
   if(result.cookie)res.setHeader('Set-Cookie',result.cookie);
   return send(result.status||200,result.data);
  }
  const pairing=command.action==='pair';
  const result=pairing?pair(draft,auth,secret,now,owner):apply(draft,auth,command,context,now);
  if(result){
   try{persist(draft);}
   catch{return send(503,{error:'O placar não foi salvo. Confira a sala e tente novamente.'});}
   state=draft;
  }
  send(200,pairing?result:snapshot(state,authorize(state,req.headers,secret,now,owner),now));
 }catch(e){
  send(e.status||400,{error:e.code||e instanceof SyntaxError||e instanceof TypeError?'Não foi possível registrar.':e.message});
 }
}
if(tlsPort){
 const key=fs.readFileSync(process.env.BLOOM_TLS_KEY);
 const cert=fs.readFileSync(process.env.BLOOM_TLS_CERT);
 https.createServer({key,cert},handle).listen(tlsPort,ip);
}
http.createServer(handle).listen(port,ip);
