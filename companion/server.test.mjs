import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
test('guest voting, host control and stale result rejection',async t=>{
 const root=fs.mkdtempSync(join(os.tmpdir(),'bloom-'));
 const ip='127.0.0.1',port=19438,url='http://'+ip+':'+port;
 const secret=randomBytes(32).toString('hex');
 fs.writeFileSync(join(root,'host'),secret);
 fs.writeFileSync(join(root,'catalog.json'),JSON.stringify([{title:'One',players:2},{title:'Two',players:3}]));
 const proc=spawn(process.execPath,['companion/server.mjs'],{env:{BLOOM_DATA:root,BLOOM_IP:ip,BLOOM_PORT:port}});
 t.after(()=>{proc.kill();fs.rmSync(root,{recursive:true,force:true});});
 let state;
 for(let i=0;i<40;i++){try{state=await (await fetch(url+'/state')).json();break;}catch{await sleep(50);}}
 assert.ok(state);
 const act=(action,value,id,host=false,origin=url)=>fetch(url+'/action',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,Authorization:host?'Bearer '+secret:''},body:JSON.stringify({action,value,id,player:'a'.repeat(32)})});
 assert.equal((await act('start',['A','B'])).status,403);
 assert.equal((await act('vote',0,state.poll.id,false,'http://other')).status,403);
 assert.equal((await act('vote',0,state.poll.id)).status,200);
 assert.deepEqual((await (await act('vote',1,state.poll.id)).json()).tally,[0,1]);
 const s=await (await act('start',['A','B'],null,true)).json();
 assert.equal((await act('win',0,s.t.id+':0',true)).status,200);
 assert.equal((await act('win',0,s.t.id+':0',true)).status,409);
 assert.equal((await fetch(url+'/host')).status,404);
});
