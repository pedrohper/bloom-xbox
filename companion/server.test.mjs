import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
const ip='127.0.0.1',port=19438,url='http://'+ip+':'+port;
async function boot(t,saved){
 const root=fs.mkdtempSync(join(os.tmpdir(),'bloom-')),file=join(root,'party.json');
 const secret=randomBytes(32).toString('hex');
 fs.writeFileSync(join(root,'pairing-key'),secret);
 fs.writeFileSync(join(root,'catalog.json'),JSON.stringify([{title:'One',players:2},{title:'Two',players:3}]));
 if(saved)fs.writeFileSync(file,JSON.stringify(saved));
 let proc;
 const stop=async()=>{if(proc&&proc.exitCode===null&&proc.signalCode===null){const done=once(proc,'exit');proc.kill();await done;}};
 let headers={};
 const get=async path=>(await fetch(url+path,{headers})).json();
 const start=async()=>{
  proc=spawn(process.execPath,['companion/server.mjs'],{env:{BLOOM_DATA:root,BLOOM_IP:ip,BLOOM_PORT:port}});
  for(let i=0;i<100;i++){try{await get('/state');return;}catch{await sleep(50);}}
  assert.fail('Servidor não iniciou.');
 };
 t.after(async()=>{await stop();fs.rmSync(root,{recursive:true,force:true});});
 await start();
 const player='a'.repeat(32);
 const post=(auth,body,origin=url)=>fetch(url+'/action',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,...auth},body:JSON.stringify({...body,player})});
 const session=await (await post({Authorization:'Bearer '+secret},{action:'pair'})).json();
 headers={Authorization:'Bearer '+session.token};
 const act=async(action,value,id,host=false,origin=url,token=session.token)=>{
  let {room}=await get('/state');
  const guest={'X-Bloom-Player':player,'X-Bloom-Invite':room.invite};
  const auth=host?{Authorization:'Bearer '+token}:guest;
  const request=()=>({roomId:room.id,revision:room.revision,requestId:randomBytes(16).toString('hex')});
  if(action==='vote'&&!host&&!room.members.length&&origin===url){
   const joined=await post(guest,{...request(),action:'join',value:{name:'Visitante',icon:0}});
   assert.equal(joined.status,200);room=(await joined.json()).room;
  }
  return post(auth,{action,value,id,...request()},origin);
 };
 const ok=async(...args)=>{const r=await act(...args),s=await r.json();assert.equal(r.status,200,JSON.stringify(s));return s;};
 return {act,ok,get,file,headers,read:()=>JSON.parse(fs.readFileSync(file)),restart:async()=>{await stop();await start();}};
}
const oldPoll=()=>({id:'poll-old',choices:[{title:'One',players:2}],votes:{x:0},closed:false});
test('guest voting, host control and stale result rejection',async t=>{
 const {act,get}=await boot(t);
 const state=await get('/state');
 assert.equal((await act('start',['A','B'])).status,403);
 assert.equal((await act('vote',0,state.poll.id,false,'http://other')).status,403);
 assert.equal((await act('vote',0,state.poll.id)).status,200);
 assert.deepEqual((await (await act('vote',1,state.poll.id)).json()).tally,[0,1]);
 const s=await (await act('start',['A','B'],null,true)).json();
 assert.equal((await act('win',0,s.room.matchId,true)).status,200);
 assert.equal((await act('win',0,s.room.matchId,true)).status,409);
 assert.equal((await fetch(url+'/host')).status,404);
});
test('convidado, chave errada e outra origem não controlam a festa',async t=>{
 const {act,ok,get,read}=await boot(t);
 const s=await ok('start',['A','B'],null,true);
 const done=await ok('win',0,s.room.matchId,true),before=read();
 for(const [action,value,id] of [['poll',60],['close'],['teams',['A','B','C','D']],['start',['A','B']],['win',0,s.t.id+':1'],['rematch',null,s.t.id],['outra']]){
  assert.equal((await act(action,value,id)).status,403,action);
  assert.equal((await act(action,value,id,true,url,'0'.repeat(64))).status,403,action);
  assert.equal((await act(action,value,id,true,'http://other')).status,403,action);
 }
 assert.deepEqual(read(),before);
 assert.deepEqual(await get('/state'),done);
});
test('votação com tempo valida a duração e sobrevive ao reinício',async t=>{
 const {act,ok,get,read,restart}=await boot(t);
 assert.equal((await get('/state')).remaining,null);
 const first=(await get('/state')).poll.id;
 for(const bad of [5,3601,1.5,'60',-60])assert.equal((await act('poll',bad,null,true)).status,400);
 assert.equal((await get('/state')).poll.id,first);
 const s=await ok('poll',60,null,true);
 assert.ok(s.remaining>55000&&s.remaining<=60000);
 await ok('vote',0,s.poll.id);
 const {endsAt}=read().poll;
 await restart();
 assert.equal(read().poll.endsAt,endsAt);
 const again=await get('/state');
 assert.ok(again.remaining>0&&again.remaining<=s.remaining);
 assert.equal((await ok('close',null,null,true)).remaining,null);
 assert.equal((await act('vote',0,s.poll.id)).status,409);
 assert.equal((await ok('poll',undefined,null,true)).remaining,null);
 assert.equal('endsAt' in read().poll,false);
});
test('tempo esgotado encerra a votação também em /screen',async t=>{
 const {act,get}=await boot(t,{poll:{...oldPoll(),endsAt:Date.now()-1},wins:[],teams:[]});
 const s=await get('/state');
 assert.equal(s.poll.closed,true);assert.equal(s.remaining,null);assert.deepEqual(s.tally,[1]);
 assert.equal((await get('/screen')).poll.closed,true);
 assert.equal((await act('vote',0,'poll-old')).status,409);
});
test('revanche usa os mesmos nomes e registra campeões uma vez',async t=>{
 const {act,ok,get,read,restart}=await boot(t);
 assert.equal((await act('rematch',null,null,true)).status,409);
 const s=await ok('start',['A + B','C + D'],null,true);
 assert.equal((await act('rematch',null,s.t.id,true)).status,400);
 const end=await ok('win',0,s.room.matchId,true);
 assert.equal(end.champions.length,1);
 assert.equal(end.champions[0].name,end.t.champion);assert.equal(end.champions[0].players,2);
 assert.ok(Math.abs(end.champions[0].at-Date.now())<10000);
 const again=await ok('rematch',null,s.t.id,true);
 assert.notEqual(again.t.id,s.t.id);assert.equal(again.t.champion,undefined);
 assert.deepEqual([...again.t.waiting].sort(),['A + B','C + D']);
 assert.deepEqual(again.champions,end.champions);assert.deepEqual(again.ranking,end.ranking);
 assert.equal((await act('rematch',null,s.t.id,true)).status,409);
 const last=await ok('win',1,again.room.matchId,true);
 assert.deepEqual(last.champions.map(c=>c.name),[last.t.champion,end.t.champion]);
 await restart();
 assert.deepEqual((await get('/state')).champions,last.champions);
});
test('dados antigos são preservados e /screen mantém o formato',async t=>{
 const old={poll:oldPoll(),wins:['Ana','Ana','Bia'],teams:['Ana + Bia'],extra:{keep:1},
  t:{round:1,next:['Ana'],waiting:[],results:[{pair:['Ana','Bia'],winner:'Ana',round:1}],champion:'Ana',id:'t-old'}};
 const {ok,get,read,file}=await boot(t,old);
 const s=await get('/state');
 assert.deepEqual(s.champions,[{id:'t-old',name:'Ana',players:2,at:null}]);
 const screen={poll:{id:'poll-old',choices:old.poll.choices,closed:false},tally:[1],teams:old.teams,t:old.t,ranking:[['Ana',2],['Bia',1]]};
 const {room,...legacy}=await get('/screen');assert.ok(room.id);assert.deepEqual(legacy,screen);
 for(const [k,v] of Object.entries(old))assert.deepEqual(read()[k],v);
 await ok('poll',60,null,true);
 const now=await get('/screen');
 assert.deepEqual(Object.keys(now).sort(),[...Object.keys(screen),'room'].sort());
 assert.deepEqual(Object.keys(now.poll).sort(),['choices','closed','id']);
 const saved=read();
 for(const key of ['wins','teams','t','extra'])assert.deepEqual(saved[key],old[key]);
 assert.equal(fs.statSync(file).mode&0o777,0o600);
 const next=await ok('rematch',null,'t-old',true);
 assert.deepEqual([...next.t.waiting].sort(),['Ana','Bia']);
});
test('only host can send a catalog selection to the Xbox',async t=>{
 const {get,act,ok}=await boot(t);
 assert.equal((await act('select',0)).status,403);
 assert.equal((await act('select',-1,null,true)).status,400);
 await ok('select',(await get('/games'))[0].id,null,true);
 assert.equal((await get('/screen')).selection.title,'One');
 assert.equal((await get('/state')).selection,undefined);
 await ok('select',null,null,true);
 assert.equal((await get('/screen')).selection,undefined);
});
test('a escolha da TV sobrevive ao reinício até vencer ou ser retirada', async t=>{
 const {ok,get,restart}=await boot(t);
 await ok('select',(await get('/games'))[1].id,null,true);
 await restart();
 assert.equal((await get('/screen')).selection.title,'Two');
 await ok('select',null,null,true);
 await restart();
 assert.equal((await get('/screen')).selection,undefined);
});
test('seleção expirada não volta para a TV',async t=>{
 const {get}=await boot(t,{poll:oldPoll(),teams:[],wins:[],selection:{title:'One'},selectionExpiry:1});
 assert.equal((await get('/screen')).selection,undefined);
});
test('só capas indexadas do catálogo são servidas',async t=>{
 const {get,restart,file,headers}=await boot(t);
 const dir=join(file,'..','art');
 fs.mkdirSync(dir);
 fs.writeFileSync(join(dir,'index.json'),JSON.stringify([{title:'Two',id:7}]));
 fs.writeFileSync(join(dir,'7.webp'),'fixture');
 await restart();
 const games=await get('/games');
 assert.equal(games[1].art,7);
 assert.equal(games[0].art,undefined);
 assert.equal((await fetch(url+'/art/7',{headers})).headers.get('content-type'),'image/webp');
 assert.equal((await fetch(url+'/art/8',{headers})).status,404);
 assert.equal((await fetch(url+'/art/host',{headers})).status,404);
});
