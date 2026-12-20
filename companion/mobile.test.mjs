import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {randomBytes} from 'node:crypto';

const nonce=()=>randomBytes(16).toString('hex');
const origin='http://127.0.0.1:19461';
async function fixture(t){
 const dir=fs.mkdtempSync(join(tmpdir(),'bloom-pwa-'));
 const manager=nonce()+nonce(),party=nonce()+nonce();
 const write=(n,v)=>fs.writeFileSync(join(dir,n),v);
 write('management-key',manager);write('pairing-key',party);
 write('catalog.json',JSON.stringify([{title:'Super Mario Kart',system:'SNES',players:2,path:'privado'},{title:'Sonic Adventure',system:'DC',players:1}]));
 fs.mkdirSync(join(dir,'art'));
 write('art/index.json',JSON.stringify([{id:1,title:'Super Mario Kart',system:'SNES'}]));
 write('art/1.webp','fake');
 let child;
 async function stop(){if(child?.exitCode===null&&!child.signalCode){const done=once(child,'exit');child.kill();await done;}}
 const start=async()=>{
  child=spawn(process.execPath,['companion/server.mjs'],{env:{BLOOM_IP:'127.0.0.1',BLOOM_DATA:dir,BLOOM_PORT:19461,BLOOM_HUB_ORIGIN:'https://hub.invalid'}});
  for(let n=0;n<90;n++){try{if((await fetch(origin+'/state')).ok)return;}catch{}await sleep(40);}
  assert.fail('Servidor de teste indisponível');
 };
 t.after(async()=>{await stop();fs.rmSync(dir,{recursive:true,force:true});});
 await start();
 async function api(path,headers={},body,status=200){
  const route=path.startsWith('/')?path:'/mobile/api/'+path;
  const r=await fetch(origin+route,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined});
  assert.equal(r.status,status,route+' HTTP '+r.status);
  if(route.startsWith('/mobile/api/'))assert.match(r.headers.get('cache-control'),/no-store/);
  if(status===204)return;
  if(r.headers.get('content-type')?.includes('application/json')){
   const data=await r.json();if(path==='pair'&&r.ok)data.cookie=r.headers.get('set-cookie');return data;
  }
  return r;
 }
 const sign=async key=>({Authorization:'Bearer '+(await api('/action',{Authorization:'Bearer '+key},{action:'pair',player:nonce()})).token});
 const admin=await sign(manager);
 const code=async profile=>(await api('code',admin,{profile})).code;
 async function device(profile){
  const issued=await code(profile);
  const {cookie,...me}=await api('pair',{}, {code:issued,name:'Celular'});
  assert.match(cookie,/HttpOnly/i);assert.match(cookie,/SameSite=Strict/i);assert.match(cookie,/Path=\/mobile\/api\//i);
  assert.equal(me.profile,profile);
  await api('pair',{}, {code:issued,name:'Outro'},400);
  return {Cookie:cookie.split(';')[0],'X-Bloom-Profile':profile};
 }
 return {api,device,admin,host:await sign(party),restart:async()=>{await stop();await start();},code,dir};
}
test('convidado, organizador da Festa e QR raiz não administram vínculos privados',async t=>{
 const {api,admin,host,code}=await fixture(t);
 assert.equal((await api('/state',admin)).room.mobile,true);
 for(const auth of [{},host]){
  assert.ok(!(await api('/state',auth)).room.mobile);
  await api('devices',auth,null,403);await api('code',auth,{profile:'Pedro'},403);
  await api('me',auth,null,401);await api('games',auth,null,401);await api('art/1',auth,null,401);
 }
 await api('code',admin,{profile:'Festa'},400);
 const pin=await code('Pedro');assert.match(pin,/^\d{6}$/);
 assert.ok((await api('devices',admin)).active);
 await api('cancel',admin,{},204);await api('pair',{}, {code:pin,name:'Celular'},400);
 const pin2=await code('Pedro');
 await api('pair',{Origin:'https://other.invalid'},{code:pin2,name:'Telefone'},403);
 for(let i=0;i<5;i++)await api('pair',{}, {code:pin2==='000000'?'999999':'000000',name:'Teste'},400);
 await api('pair',{}, {code:pin2,name:'Teste'},400);
});
test('favoritos e tempo sobrevivem ao reinício sem atravessar perfis ou ir à TV',async t=>{
 const {api,admin,device,restart}=await fixture(t);
 const pedro=await device('Pedro'),ronaldo=await device('Ronaldo');
 const [game]=await api('games',pedro);
 assert.ok(game.franchise.includes('Mario'));assert.equal(game.path,undefined);
 assert.equal((await api('art/1',pedro)).headers.get('content-type'),'image/webp');
 const gameId=game.id;
 await api('action',pedro,{action:'favorite',gameId,value:true});
 const entry={action:'session',gameId,seconds:6543,requestId:nonce()};
 await api('action',pedro,entry);await restart();await api('action',pedro,entry);
 const saved=await api('me',pedro);
 assert.deepEqual(saved.favorites,[gameId]);assert.equal(saved.history.length,1);assert.equal(saved.totalSeconds,6543);
 assert.equal(saved.savesUrl,'https://hub.invalid/jogos#saves');
 assert.equal((await api('me',ronaldo)).savesUrl,undefined);
 assert.deepEqual((await api('me',ronaldo)).favorites,[]);assert.equal((await api('me',ronaldo)).totalSeconds,0);
 await api('action',{...pedro,'X-Bloom-Profile':'Ronaldo'},entry,401);
 await api('action',pedro,{...entry,seconds:6},409);
 for(const p of ['/screen','/state']){
  const s=await api(p);
  assert.ok(!JSON.stringify(s).includes('Pedro'));assert.equal(s.mobile,undefined);
 }
 const {devices}=await api('devices',admin);
 await api('revoke',admin,{id:devices.find(x=>x.profile==='Pedro').id},204);
 await api('me',pedro,null,401);await api('games',pedro,null,401);await api('art/1',pedro,null,401);
 await api('logout',ronaldo,{},204);await api('me',ronaldo,null,401);
});
test('o celular somente sugere, limpa a própria sugestão e enfileira por revisão',async t=>{
 const {api,device}=await fixture(t);const a=await device('Gustavo'),b=await device('Ronaldo');
 const [game]=await api('games',a);
 const cmd=async(action,headers,status=200,extra={})=>{
  const {room}=await api('me',headers);
  return api('action',headers,{action,gameId:game.id,roomId:room.id,revision:room.revision,requestId:nonce(),...extra},status);
 };
 for(const action of ['start','launch','win','point','transfer','end','delete','restore','revoke','pair','vote'])await cmd(action,a,403);
 await cmd('suggest',a);assert.equal((await api('/screen')).selection.title,game.title);
 await cmd('clear',b,403);await cmd('clear',a);assert.equal((await api('/screen')).selection,undefined);
 await cmd('enqueue',a,409,{revision:0});
 const requestId=nonce();
 await cmd('enqueue',a,200,{requestId});await cmd('enqueue',a,200,{requestId});
 assert.equal((await api('/screen')).room.queue.length,1);
 await api('/action',a,{action:'end'},403);
});
test('manifesto, ícones e fontes locais, sem rota genérica para arquivos',async t=>{
 const {api}=await fixture(t);
 const manifest=await (await api('/mobile/manifest.webmanifest')).json();
 assert.equal(manifest.start_url,'/mobile/');assert.equal(manifest.scope,'/mobile/');
 for(const icon of manifest.icons){
  const path=new URL(icon.src,origin+'/mobile/').pathname;
  const data=Buffer.from(await (await api(path)).arrayBuffer());
  assert.equal(data.readUInt32BE(16),Number(icon.sizes.split('x')[0]));
 }
 await api('/mobile/fredoka.woff2');await api('/mobile/sw.js');
 await api('/mobile/server.mjs',{},null,404);await api('/mobile/party.json',{},null,404);
});

test('o organizador comum não revoga nem ocupa as vagas de quem gerencia a biblioteca',async t=>{
 const {api,host,admin,code}=await fixture(t);
 await code('Ronaldo');
 const {room}=await api('/state',host);
 await api('/action',host,{action:'revoke',roomId:room.id,revision:room.revision,requestId:nonce()});
 assert.equal((await api('devices',admin)).active,true);
 assert.ok(!(await api('/state',host)).room.host);
});
test('uma sugestão não redefine o jogo do placar e repetir a limpeza não apaga outra seleção',async t=>{
 const {api,device,host}=await fixture(t);
 const phone=await device('Gustavo');
 const [one,two]=await api('games',phone);
 async function manage(action,value){
  const {room}=await api('/state',host);
  return api('/action',host,{action,value,roomId:room.id,revision:room.revision,requestId:nonce()});
 }
 const {room}=await manage('add',{name:'Ana',icon:0});
 await manage('select',one.id);
 const send=async(action,requestId=nonce())=>{
  const {room}=await api('me',phone);
  return api('action',phone,{action,requestId,roomId:room.id,revision:room.revision,gameId:two.id});
 };
 await send('suggest');
 const result=await manage('point',room.members[0].id);
 assert.equal(result.room.history[0].game.id,one.id);
 const id=nonce();await send('clear',id);await manage('select',one.id);
 await send('clear',id);
 assert.equal((await api('/screen')).selection.id,one.id);
});

test('troca da chave de gestão invalida aparelhos e códigos antigos, sem ocupar vagas',async t=>{
 const {api,device,dir,restart}=await fixture(t);
 const old=await device('Pedro');
 const secret=nonce()+nonce();
 fs.writeFileSync(join(dir,'management-key'),secret);
 await restart();
 const {token}=await api('/action',{Authorization:'Bearer '+secret},{action:'pair',player:nonce()});
 const data=await api('devices',{Authorization:'Bearer '+token});
 assert.deepEqual(data.devices,[]);
 await api('me',old,null,401);
});
