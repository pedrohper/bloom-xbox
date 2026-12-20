// Browser test on loopback, using fresh profiles and no external requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import fs from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

const require=createRequire(new URL('../tests/web/package.json',import.meta.url));
let chromium;
try{({chromium}=require('playwright-core'));}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}
test('QR privado, vínculo, biblioteca, favorito, sugestão, modo offline sem dados e revogação', {skip:!chromium,timeout:50000},async t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'bloom-phones-'));
 const secret=randomBytes(32).toString('hex');
 const write=(file,data)=>fs.writeFileSync(join(root,file),data);
 write('pairing-key',randomBytes(32).toString('hex'));write('management-key',secret);
 write('catalog.json',JSON.stringify([{title:'Super Mario Kart',system:'SNES',players:2},{title:'Sonic Adventure',system:'DC',players:1}]));
 const url='http://127.0.0.1:19463';
 const proc=spawn(process.execPath,['companion/server.mjs'],{env:{BLOOM_IP:'127.0.0.1',BLOOM_PORT:19463,BLOOM_DATA:root,BLOOM_HUB_ORIGIN:'https://hub.invalid',BLOOM_QR:process.env.BLOOM_QR}});
 let browser;
 t.after(async()=>{
  await browser?.close();
  if(proc.exitCode===null&&!proc.signalCode){const end=once(proc,'exit');proc.kill();await end;}
  fs.rmSync(root,{recursive:true,force:true});
 });
 for(let i=0;i<80;i++){try{if((await fetch(url+'/state')).ok)break;}catch{}await sleep(50);}
 browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking']});
 const errors=[];
 async function phone(width){
  const page=await browser.newPage({viewport:{width,height:812},hasTouch:true});
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  await page.context().route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  return page;
 }
 const admin=await phone(390),p=await phone(320);
 await admin.goto(url+'/#'+secret);
 await admin.click('#devicesPanel summary');
 await admin.selectOption('#mobileProfile','Pedro');
 await admin.click('#createCode');
 await admin.locator('#pairCode').waitFor();
 if(process.env.BLOOM_QR)await admin.waitForFunction(()=>document.querySelector('#pairQR').naturalWidth>0);
 const link=await admin.getAttribute('#pairLink','href');
 assert.ok(link?.startsWith(url+'/mobile/#pair='));
 await p.goto(link);
 await p.waitForFunction(()=>document.querySelector('#code').value.length===6);
 assert.equal(await p.evaluate(()=>location.hash),'');
 await p.fill('#name','Teste celular');await p.click('#connect');
 await p.click('#enter');
 await p.selectOption('#franchise','Mario Kart');await p.click('#grid button');
 await p.click('#star');await p.locator('#star[aria-pressed=true]').waitFor();
 await p.click('#suggest');await p.locator('#feedback').filter({hasText:'enviada'}).waitFor();
 const screen=await (await fetch(url+'/screen')).json();
 assert.equal(screen.selection.title,'Super Mario Kart');
 assert.ok(!JSON.stringify(screen).includes('Pedro'));
 await p.fill('#minutes','45');await p.click('#review');await p.click('#confirm');
 await p.locator('#feedback').filter({hasText:'registrado'}).waitFor();
 await p.click('#close');await p.click('#history');
 assert.match(await p.innerText('#total'),/45 min/);
 await p.evaluate(async()=>{await navigator.serviceWorker.ready;});
 await p.waitForFunction(()=>navigator.serviceWorker.controller!==null);
 const cached=await p.evaluate(async()=>Promise.all((await caches.keys()).map(async name=>(await (await caches.open(name)).keys()).map(r=>r.url))));
 assert.ok(cached.flat().length>=5);
 assert.ok(cached.flat().every(s=>s.startsWith(url+'/mobile/')&&!s.includes('api/')&&!s.includes('#')));
 for(const page of [admin,p])assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 await p.context().setOffline(true);await p.reload();
 await p.locator('#retry').waitFor();
 assert.doesNotMatch(await p.innerText('body'),/Pedro|Mario Kart|45 min/);
 await admin.getByRole('button',{name:/Revogar acesso de Teste celular/}).click();
 await admin.locator('#deviceList').filter({hasText:'Nenhum celular'}).waitFor();
 await p.context().setOffline(false);await p.click('#retry');
 await p.locator('#code').waitFor();assert.doesNotMatch(await p.innerText('body'),/Pedro|Mario Kart/);
 assert.deepEqual(errors,[]);
});
