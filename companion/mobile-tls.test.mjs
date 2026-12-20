import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {request} from 'node:https';
import {setTimeout as sleep} from 'node:timers/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import fs from 'node:fs';

test('TLS local valida o certificado e separa a PWA do placar HTTP',async t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'bloom-tls-'));
 let proc;
 t.after(async()=>{
  if(proc?.exitCode===null&&!proc.signalCode){const done=once(proc,'exit');proc.kill();await done;}
  fs.rmSync(root,{recursive:true,force:true});
 });
 const key=join(root,'test.key'),cert=join(root,'test.crt');
 execFileSync('openssl',['req','-new','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
  '-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
 const secret=randomBytes(32).toString('hex');
 fs.writeFileSync(join(root,'management-key'),secret);
 fs.writeFileSync(join(root,'pairing-key'),randomBytes(32).toString('hex'));
 fs.writeFileSync(join(root,'catalog.json'),'[]');
 const url='http://127.0.0.1:19465',tls='https://127.0.0.1:19466';
 proc=spawn(process.execPath,['companion/server.mjs'],{env:{
  BLOOM_DATA:root,BLOOM_IP:'127.0.0.1',BLOOM_PORT:'19465',BLOOM_TLS_PORT:'19466',BLOOM_TLS_KEY:key,BLOOM_TLS_CERT:cert,
 }});
 for(let n=0;n<90;n++){try{if((await fetch(url+'/screen')).ok)break;}catch{}await sleep(40);}
 const call=(path,token,body)=>new Promise((resolve,reject)=>{
  const req=request(tls+path,{ca:fs.readFileSync(cert),method:body?'POST':'GET',
   headers:{Origin:tls,Authorization:'Bearer '+token,'Content-Type':'application/json'}},res=>{
   let data='';res.on('data',chunk=>data+=chunk);res.on('end',()=>resolve({status:res.statusCode,data:JSON.parse(data)}));
  });
  req.on('error',reject);req.end(JSON.stringify(body));
 });
 const result=await call('/action',secret,{action:'pair'});
 assert.equal(result.status,200);
 assert.equal((await call('/state',result.data.token)).data.room.mobile,true);
 assert.equal((await call('/mobile/api/devices',result.data.token)).status,200);
 assert.equal((await fetch(url+'/screen')).status,200);
 assert.equal((await fetch(url+'/mobile/api/pair',{method:'POST',headers:{Origin:url,'Content-Type':'application/json'},body:'{}'})).status,403);
});
