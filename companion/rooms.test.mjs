import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const id=()=>randomBytes(16).toString('hex');
const url='http://127.0.0.1:19449';
async function fixture(t){
 const dir=fs.mkdtempSync(join(tmpdir(),'party-test-')),root=id()+id(),player=id();
 const games=[{title:'Dois',system:'TV',players:2},{title:'Um',system:'TV',players:2},{title:'Privado',system:'Outro',players:1}];
 const json=name=>join(dir,name+'.json');
 const write=(name,obj)=>fs.writeFileSync(json(name),JSON.stringify(obj));
 write('catalog',games);write('health',{checked:Date.now(),total:418});
 fs.writeFileSync(join(dir,'pairing-key'),root);
 let proc;
 const stop=async()=>{if(proc?.exitCode===null&&!proc.signalCode){const end=once(proc,'exit');proc.kill();await end;}};
 const get=async(path='/state',headers={})=>fetch(url+path,{headers});
 const read=async(headers={},path='/state')=>(await get(path,headers)).json();
 const start=async()=>{
  proc=spawn(process.execPath,['companion/server.mjs'],{env:{BLOOM_DATA:dir,BLOOM_IP:'127.0.0.1',BLOOM_PORT:'19449'}});
  for(let i=0;i<80;i++){try{await get();return;}catch{await sleep(35);}}
  assert.fail('servidor de teste indisponível');
 };
 t.after(async()=>{await stop();fs.rmSync(dir,{recursive:true,force:true});});
 await start();
 const send=async(headers,body,status=200)=>{
  const res=await fetch(url+'/action',{method:'POST',headers:{Origin:url,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  const data=await res.json();
  assert.equal(res.status,status,body.action+' '+(data.error||res.status));
  return data;
 };
 const master={Authorization:'Bearer '+root};
 const pair=async()=>({Authorization:'Bearer '+(await send(master,{action:'pair',player})).token});
 const host=await pair();
 const action=async(action,value,headers=host,expected=200,overrides={})=>{
  const {room}=await read(headers);
  return send(headers,{action,value,roomId:room.id,revision:room.revision,player:headers['X-Bloom-Player']||player,requestId:id(),...overrides},expected);
 };
 const guest=async()=>({'X-Bloom-Player':id(),'X-Bloom-Invite':(await read(host)).room.invite});
 return {dir,read,get,action,send,host,guest,master,pair,restart:async()=>{await stop();await start();},reorder:()=>write('catalog',games.reverse())};
}
test('sala persiste entre consoles com duas corridas, sem duplicar respostas perdidas',async t=>{
 const {read,action,guest,host,restart}=await fixture(t);
 const phone=await guest();
 const a=await action('join',{name:'Ana',icon:3},phone);
 const member=a.room.me;
 assert.ok(member);assert.equal((await read(phone)).room.me,member);
 await action('add',{name:'Bia',icon:1});
 await action('transfer','switch');
 const req={requestId:id()};
 const one=await action('point',member,host,200,req);
 await action('point',member,host,200,{...req,revision:one.room.revision-1});
 await action('point',member,host,409,{revision:one.room.revision-1});
 await action('point',member);await restart();
 assert.equal((await read(phone)).room.me,member);
 const after=await action('transfer','xbox');
 const tv=await read({},'/screen');
 assert.equal(tv.room.id,a.room.id);assert.equal(tv.room.revision,after.room.revision);
 assert.deepEqual(tv.ranking,[['Ana',2]]);assert.deepEqual(tv.room.history.map(x=>x.target),['switch','switch']);
 assert.equal(tv.room.target,'xbox');
 const undo=await action('undo');
 assert.deepEqual(undo.ranking,[['Ana',1]]);assert.equal(undo.room.undoable,false);
 await action('undo',null,host,409);
});
test('troca de sessão, convite e encerramento revogam privilégios sem expor dados',async t=>{
 const {host,guest,action,master,read,get,pair}=await fixture(t);
 const phone=await guest();
 assert.equal((await read(master)).room.pairRequired,true);
 for(const auth of [{},master,phone])assert.equal((await get('/games',auth)).status,403);
 const a=await action('join',{name:'Um',icon:0},phone);
 for(const path of ['/state','/screen']){
  const s=await read({},path);
  for(const secret of [host.Authorization.slice(7),phone['X-Bloom-Invite'],phone['X-Bloom-Player'],'Privado','health','archives','sessions'])assert.ok(!JSON.stringify(s).includes(secret));
 }
 await action('join',{name:'um',icon:0},await guest(),409);
 await action('point',a.room.me,phone,403);
 await action('vote',0,phone,200,{id:a.poll.id});
 await action('kick',a.room.me);await action('vote',1,phone,403,{id:a.poll.id});
 await action('join',{name:'Outro',icon:0},phone,403);
 const fresh=await guest();
 await action('rotate');await action('join',{name:'Outro',icon:0},fresh,403);
 await action('revoke');await action('end',null,host,403);
 const h=await pair();const end=await action('end',null,h);
 assert.ok(end.room.closed);assert.equal(end.room.archives.length,1);
 assert.equal((await read()).room.members.length,0);
 const next=await action('reopen',null,h);
 assert.notEqual(next.room.id,a.room.id);assert.equal(next.room.closed,false);
 await action('transfer','phone',h,409,{roomId:a.room.id});
 assert.notEqual(next.room.invite,phone['X-Bloom-Invite']);
});
test('fila e sorteio por ID estável, com avanço explícito e placar manual',async t=>{
 const {read,action,host,restart,reorder}=await fixture(t);
 const catalog=await read(host,'/games');
 assert.ok(catalog[0].id);await action('enqueue',catalog[1].id);
 const b=await action('enqueue',catalog[0].id);
 const item=b.room.queue[1].id;
 await action('next',item,host,409);
 await action('up',item);
 reorder();await restart();
 const s=await action('next',item);
 assert.equal((await read({},'/screen')).selection.title,'Dois');
 await action('remove',s.room.queue[0].id);
 await action('vote',0,host,200,{id:s.poll.id});
 await action('draw',null,host,409);
 await action('close');
 const drawn=await action('draw');
 assert.equal(drawn.room.queue[0].game.title,s.poll.choices[0].title);
 await action('draw',null,host,409);
});
test('revisão obrigatória, escrita atômica, duplas, desfazer final e arquivar campeão',async t=>{
 const {dir,action,host,send,read}=await fixture(t);
 await send(host,{action:'transfer',value:'switch'},409);
 const teams=(await action('teams',['A','B','C','D'])).teams;
 const s=await action('start',teams);
 const match={id:s.room.matchId};
 const won=await action('win',0,host,200,match);
 assert.equal(won.champions[0].name,won.t.champion);
 const undone=await action('undo');
 assert.deepEqual(undone.t,s.t);assert.equal(undone.champions.length,0);
 const other=await action('win',1,host,200,{id:undone.room.matchId});
 assert.notEqual(other.t.champion,won.t.champion);
 fs.mkdirSync(join(dir,'party.json.new'));
 await action('end',null,host,503);
 assert.deepEqual(await read(host),other);
 fs.rmdirSync(join(dir,'party.json.new'));
 const ended=await action('end');
 assert.equal(ended.room.archives[0].champion,other.t.champion);
 assert.equal(ended.room.archives[0].results,1);
});

test('o QR de organização não reutiliza a chave que já esteve no SSD',t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'bloom-prep-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=n=>join(dir,n),write=(n,v)=>fs.writeFileSync(file(n),v);
 write('host',id()+id());
 write('games.json','[]');write('original.cfg',JSON.stringify({party:{host:'legacy-qr'},tags:{}}));
 // O adaptador recebido pelo gerador é sintético. A chave não aparece na saída do teste.
 write('qr.cjs',`module.exports=class {addData(url){this.url=url;}make(){this.modules=[[this.url.includes('#')]];}}`);
 const env={BLOOM_DATA:dir,BLOOM_IP:'127.0.0.1',BLOOM_QR:file('qr.cjs')};
 execFileSync(process.execPath,['companion/prepare.cjs',file('original.cfg'),file('games.json'),file('index.cfg')],{env});
 const {party}=JSON.parse(fs.readFileSync(file('index.cfg')));
 assert.deepEqual(Object.keys(party).sort(),['qr','url']);
 assert.ok(!fs.readFileSync(file('host')).equals(fs.readFileSync(file('pairing-key'))));
 assert.equal(fs.statSync(file('organizar.svg')).mode&0o777,0o600);
 assert.match(fs.readFileSync(file('organizar.svg'),'utf8'),/M4 4h1/);
});

test('expulsão preserva resultado fechado e reconexão dos demais',async t=>{
 const {action,guest,read}=await fixture(t);
 const ana=await guest(),bia=await guest();
 const s=await action('join',{name:'Ana',icon:1},ana);
 const b=await action('join',{name:'Bia',icon:2},bia);
 await action('vote',1,ana,200,{id:s.poll.id});
 await action('close');
 const after=await action('kick',s.room.me);
 assert.deepEqual(after.tally,[0,1]);
 assert.equal((await read(bia)).room.me,b.room.me);
 await action('join',{name:'Outra',icon:0},ana,403);
});
test('uma semifinal corrigida invalida a final antiga mesmo com uma revisão recém-lida',async t=>{
 const {action,host,guest}=await fixture(t);
 const win=(s,n)=>action('win',n,host,200,{id:s.room.matchId});
 const s=await action('start',['A','B','C','D']);
 assert.ok(s.room.matchId);
 const final=await win(await win(s,0),0);
 const corrected=await win(await action('undo'),1);
 assert.notEqual(corrected.room.matchId,final.room.matchId);
 await action('win',1,host,409,{id:final.room.matchId});
 const done=await win(corrected,1);
 assert.equal(done.t.champion,corrected.t.waiting[1]);
 await action('join',{name:done.t.champion,icon:1},await guest(),409);
});
test('duplas com nomes longos podem disputar o torneio e a revanche',async t=>{
 const {action,host,guest}=await fixture(t);
 const {teams}=await action('teams',['A','B','C','D'].map(n=>n.repeat(24)));
 const s=await action('start',teams);
 const won=await action('win',0,host,200,{id:s.room.matchId});
 const next=await action('rematch',null,host,200,{id:won.t.id});
 assert.deepEqual([...next.t.waiting].sort(),teams.sort());
});
test('histórico de uma sala anterior é privado e acessível após reinício',async t=>{
 const {host,action,read,get,restart}=await fixture(t);
 const s=await action('add',{name:'Rafa',icon:2});
 await action('point',s.room.members[0].id);
 await action('end');await action('reopen');await restart();
 const path='/archive/'+s.room.id;
 assert.equal((await get(path)).status,403);
 const archived=await read(host,path);
 assert.equal(archived.history[0].winner,'Rafa');
 assert.deepEqual(archived.ranking,[['Rafa',1]]);
 assert.equal((await read(host)).room.history.length,0);
 assert.equal(archived.members,undefined);
});
