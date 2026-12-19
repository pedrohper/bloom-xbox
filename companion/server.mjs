import http from 'node:http';
import fs from 'node:fs';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {shuffle,bracket,advance,entrants,deadline,expired,crown} from './game.mjs';
const root=process.env.BLOOM_DATA,ip=process.env.BLOOM_IP,port=Number(process.env.BLOOM_PORT||8197);
if(!root||!ip||ip!=='127.0.0.1'&&!/^192\.168\.\d{1,3}\.\d{1,3}$/.test(ip))throw Error('Configure o endereço da rede de casa.');
const origin='http://'+ip+':'+port;
const secret=fs.readFileSync(join(root,'host'),'utf8').trim();
if(secret.length<32)throw Error('Configuração de anfitrião inválida.');
const catalog=JSON.parse(fs.readFileSync(join(root,'catalog.json')));
const pool=catalog.filter(g=>g.players>=2),filename=join(root,'party.json');
const round=()=>({id:randomUUID(),choices:shuffle(pool).slice(0,5),votes:{},closed:false});
let state=fs.existsSync(filename)?JSON.parse(fs.readFileSync(filename)):{poll:round(),wins:[],teams:[]};
// Files from before the history keep their last champion, without an invented date.
if(!Array.isArray(state.champions))state.champions=state.t?.champion?crown([],state.t,null):[];
const limits=new Map();
setInterval(()=>limits.clear(),60000).unref();
// Shared with the Xbox through /screen. Keep this shape stable.
function snapshot(){
  const {votes,endsAt,...poll}=state.poll;
  poll.closed=expired(state.poll,Date.now());
  const tally=poll.choices.map((_,i)=>Object.values(votes).filter(n=>n===i).length);
  const ranking=new Map();
  for(const name of state.wins)ranking.set(name,(ranking.get(name)||0)+1);
  return {poll,tally,teams:state.teams,t:state.t,ranking:[...ranking].sort((a,b)=>b[1]-a[1]).slice(0,15)};
}
function browserState(){
  const s=snapshot(),{endsAt}=state.poll;
  // A duration avoids comparing the clocks of the phone and the server.
  return {...s,remaining:endsAt&&!s.poll.closed?Math.max(0,endsAt-Date.now()):null,champions:state.champions.slice(0,10)};
}
// Keep the Xbox catalog indices stable even when the phone sorts the featured games.
const artDir=join(root,'art'),covers=new Map();
const gameKey=g=>JSON.stringify([g.system,g.title]);
try {
 for(const g of JSON.parse(fs.readFileSync(join(artDir,'index.json'),'utf8'))){
  if(Number.isSafeInteger(g.id)&&g.id>0&&fs.existsSync(join(artDir,g.id+'.webp')))covers.set(gameKey(g),g.id);
 }
} catch { covers.clear(); }
const mobile=catalog.map(g=>({...g,art:covers.get(gameKey(g))}));
const publicArt=new Set(mobile.map(g=>g.art).filter(Boolean));
http.createServer(async(req,res)=>{
 const send=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj));};
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
 const remote=req.socket.remoteAddress;
 if(!remote.startsWith(ip.slice(0,ip.lastIndexOf('.')+1))||req.headers.host!==ip+':'+port)return send(403,{});
 const path=req.url;
 if(req.method==='GET'){
  if(path==='/state')return send(200,browserState());
  if(path==='/screen'){
    let health=null;
    try {
      const {checked,online,total,matches}=JSON.parse(fs.readFileSync(join(root,'health.json')));
      if(Date.now()-checked<600000)health={checked,online,total,matches};
    } catch { /* Party remains usable without the optional backup monitor. */ }
    const screen={...snapshot(),health};
    if(state.selection && Date.now()<state.selectionExpiry)screen.selection=state.selection;
    return send(200,screen);
  }
  if(path==='/games')return send(200,mobile);
  const image=/^\/art\/([1-9]\d{0,8})$/.exec(path);
  if(image&&publicArt.has(Number(image[1]))){
    const file=fs.createReadStream(join(artDir,image[1]+'.webp'));
    file.on('error',()=>res.headersSent?res.destroy():send(404,{}));
    file.once('open',()=>{
      res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'private, max-age=3600'});
      file.pipe(res);
    });
    return;
  }
  const mime=new Map([['/','text/html'],['/party.css','text/css'],['/party.js','text/javascript']]).get(path);
  if(!mime)return send(404,{});
  res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'});
  return res.end(fs.readFileSync(new URL(path==='/'?'./index.html':'.'+path,import.meta.url)));
 }
 if(path!=='/action'||req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403,{});
 limits.set(remote,(limits.get(remote)||0)+1);
 if(limits.get(remote)>100)return send(429,{error:'Aguarde um minuto.'});
 try{
  let body='';req.setEncoding('utf8');
  for await(const chunk of req){body+=chunk;if(body.length>2048)return send(413,{});}
  const {action,value,id,player}=JSON.parse(body);
  const draft=structuredClone(state);
  if(action==='vote'){
   if(expired(draft.poll,Date.now())||id!==draft.poll.id||!Number.isInteger(value)||!draft.poll.choices[value]||!/^[a-f0-9]{32}$/.test(player))return send(409,{error:'Votação indisponível.'});
   draft.poll.votes[createHash('sha256').update(player).digest('hex')]=value;
  }else{
   if(req.headers.authorization!=='Bearer '+secret)return send(403,{error:'Use o QR do anfitrião.'});
   if(action==='select'){
     if(value!==null && (!Number.isInteger(value)||!catalog[value]))return send(400,{error:'Jogo fora do catálogo.'});
     draft.selection=value===null?null:catalog[value];
     draft.selectionExpiry=value===null?0:Date.now()+600000;
   }
   else if(action==='poll'){
     const endsAt=deadline(value,Date.now());
     draft.poll={...round(),...(endsAt?{endsAt}:{})};
   }
   else if(action==='close')draft.poll.closed=true;
   else if(action==='teams'){
     if(!Array.isArray(value)||value.length%2||value.length<4)throw Error('Use um número par de participantes, a partir de 4.');
     bracket(value);const names=shuffle(value);draft.teams=[];
     while(names.length)draft.teams.push(names.splice(0,2).join(' + '));
   }else if(action==='start'){
     if(draft.t&&!draft.t.champion)throw Error('Termine o torneio atual.');
     draft.t={...bracket(value),id:randomUUID()};
   }else if(action==='rematch'){
     if(!draft.t||id!==draft.t.id)return send(409,{error:'Este torneio já mudou.'});
     draft.t={...bracket(entrants(draft.t)),id:randomUUID()};
   }else if(action==='win'){
     if(!draft.t||id!==draft.t.id+':'+draft.t.results.length)return send(409,{error:'Esta partida já mudou.'});
     draft.wins.push(advance(draft.t,value));
     if(draft.t.champion)draft.champions=crown(draft.champions,draft.t,Date.now());
   }else return send(400,{});
  }
  fs.writeFileSync(filename+'.new',JSON.stringify(draft),{mode:0o600});
  fs.renameSync(filename+'.new',filename);state=draft;send(200,browserState());
 }catch(e){send(400,{error:e.code||e instanceof SyntaxError?'Não foi possível registrar.':e.message});}
}).listen(port,ip);
