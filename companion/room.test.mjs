import {test} from 'node:test';
import assert from 'node:assert/strict';
import {init,apply,authorize,pair,snapshot} from './room.mjs';
const pool=[{id:'1',title:'Teste',players:2}];
const host={host:true},now=1200;
test('mesmo após centenas de votos, retentar pontuação confirmada ou desfeita não pontua',()=>{
 const s=init(null,pool,now);
 const run=(action,value,n)=>apply(s,host,{action,value,player:'f'.repeat(32),requestId:n.toString(16).padStart(32,'0'),roomId:s.room.id,revision:s.room.revision,id:s.poll.id},{pool},now);
 run('add',{name:'Ana',icon:0},0);
 const member=s.room.members[0].id;
 run('point',member,1);
 for(let i=2;i<520;i++)run('vote',0,i);
 run('point',member,1);
 assert.equal(s.wins.length,1);
 run('undo',null,520);run('point',member,1);
 assert.equal(s.wins.length,0);
});
test('limite de sessão e convite é absoluto, com leitura pública após expirar',()=>{
 const s=init(null,pool,now),secret='x'.repeat(48);
 const {token}=pair(s,{master:true},secret,now);
 const headers={authorization:'Bearer '+token,'x-bloom-invite':s.room.invite};
 const check=t=>snapshot(s,authorize(s,headers,secret,t),t).room;
 assert.ok(check(now).host&&check(now).invited);
 assert.ok(!check(now+12*3600000).host&&!check(now+12*3600000).invited);
});
test('o limite de sessões da Festa preserva a gestão privada',()=>{
 const secret='root',management='private',s=init(null,pool,now);
 const admin=pair(s,{master:true,owner:true},secret,now,management);
 for(let n=0;n<10;n++)pair(s,{master:true},secret,now,management);
 assert.ok(authorize(s,{authorization:'Bearer '+admin.token},secret,now,management).manager);
});
test('votação respeita o mínimo local e duplas precisam de quatro controles',()=>{
 const xbox={id:'2',title:'Arena',system:'Xbox Series',players:4};
 const games=[...pool,xbox],s=init(null,games,now);
 const run=(action,value)=>apply(s,host,{action,value,players:4,requestId:String(s.room.revision).padStart(32,'0'),roomId:s.room.id,revision:s.room.revision},{pool:games},now);
 run('poll',0);
 assert.deepEqual(s.poll.choices,[xbox]);
 s.room.game={...xbox,players:2};
 s.teams=['A','B'];
 assert.throws(()=>run('start',s.teams),/4/);
});
