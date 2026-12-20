// Com npm ci --prefix tests/web, roda o cliente real contra dados descartáveis em loopback.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
const require=createRequire(new URL('../tests/web/package.json',import.meta.url));
let chromium;
try{({chromium}=require('playwright-core'));}
catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}
const url='http://127.0.0.1:19454';
test('dois celulares retomam a mesma sala sem perder nem duplicar partidas', {skip:!chromium,timeout:45000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'bloom-mobile-'));
 const secret=randomBytes(32).toString('hex');
 writeFileSync(join(root,'pairing-key'),secret);
 writeFileSync(join(root,'catalog.json'),JSON.stringify([{title:'Corrida',system:'SNES',players:4}]));
 let proc,browser;
 async function stop(){
  if(proc&&proc.exitCode===null&&!proc.signalCode){const done=once(proc,'exit');proc.kill();await done;}
 }
 async function start(){
  proc=spawn(process.execPath,[fileURLToPath(new URL('server.mjs',import.meta.url))],
   {env:{BLOOM_DATA:root,BLOOM_IP:'127.0.0.1',BLOOM_PORT:'19454'}});
  for(let n=0;n<80;n++){
   try{if((await fetch(url+'/state')).ok)return;}catch{}
   await sleep(40);
  }
  assert.fail('O servidor de teste não respondeu.');
 }
 t.after(async()=>{await browser?.close();await stop();rmSync(root,{recursive:true,force:true});});
 await start();
 browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking']});
 const errors=[];
 async function phone(width){
  const p=await browser.newPage({viewport:{width,height:800},hasTouch:true});
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  return p;
 }
 const host=await phone(320),guest=await phone(390);
 await host.goto(url+'/#'+secret);
 await host.locator('#manage summary').click();
 const invite=await host.inputValue('#invite');
 assert(invite.startsWith(url+'/#join='));
 assert.equal(await host.evaluate(()=>location.hash),'');
 assert(!(await host.evaluate(()=>JSON.stringify(sessionStorage))).includes(secret));
 await guest.goto(invite);
 await guest.fill('#nickname','Ana');
 await guest.click('#join');
 await guest.locator('#identity').filter({hasText:'Ana'}).waitFor();
 assert(!await guest.isVisible('#openLibrary'));
 await guest.reload();
 await guest.locator('#identity').filter({hasText:'Ana'}).waitFor();
 const score=host.getByRole('button',{name:'Ponto para Ana'});
 await score.waitFor();
 await host.selectOption('#device','switch');
 await host.click('#transfer');
 await host.locator('#destination').filter({hasText:'Switch'}).waitFor();
 // O servidor aceita o ponto, mas a resposta nunca chega ao telefone.
 await host.route(url+'/action',async route=>{
  const accepted=await route.fetch();
  assert.equal(accepted.status(),200);
  await route.abort();
 },{times:1});
 await score.click();
 await host.locator('#pending').filter({hasText:'Ainda não enviado'}).waitFor();
 await host.reload();
 await host.locator('#ranking').filter({hasText:'Ana · 1'}).waitFor();
 await host.click('#retry');
 await host.locator('#draft').waitFor({state:'hidden'});
 await score.click();
 await host.locator('#ranking').filter({hasText:'Ana · 2'}).waitFor();
 await stop();await start();
 await guest.reload();
 await guest.locator('#ranking').filter({hasText:'Ana · 2'}).waitFor();
 assert.equal(await guest.locator('#events li').count(),2);
 await host.click('#openLibrary');await host.click('#enqueue');
 await host.locator('#games button').first().click();
 await host.locator('#tvStatus').filter({hasText:'fila'}).waitFor();
 await host.click('#openLibrary');
 await host.click('#next');
 await host.locator('#queue').filter({hasText:'Biblioteca'}).waitFor();
 for(const p of [guest,host])assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
 await host.locator('#manage summary').click();
 await host.click('#end');
 await host.locator('#reopen').waitFor();
 await host.click('#reopen');
 await host.locator('#roomName').filter({hasText:'Sala da casa'}).waitFor();
 await host.locator('#archives button').first().click();
 await host.locator('#pastScore').filter({hasText:'Ana · 2'}).waitFor();
 await guest.reload();
 await guest.locator('#identity').filter({hasText:'novo convite'}).waitFor();
 assert.deepEqual(errors,[]);
});
