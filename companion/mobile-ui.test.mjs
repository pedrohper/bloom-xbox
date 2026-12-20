import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
const require=createRequire(new URL("../tests/web/package.json",import.meta.url));
let chromium;
try{({chromium}=require("playwright-core"));}catch(error){if(error.code!=="MODULE_NOT_FOUND")throw error;}
const browserTest=(name,fn)=>test(name,{skip:!chromium,timeout:30000},fn);
const root="http://127.0.0.1:19514/mobile/";
const first={id:"001",title:"Corrida & Ação",system:"SNES",franchise:"Corrida",players:2,art:10};
const titles=[first,...Array.from({length:5253},(_,i)=>({
 id:"a"+i,title:"Kart "+i,system:"GBA",franchise:"Kart",players:1
}))];
const profile=()=>({profile:"Pedro",device:"Celular 1",favorites:[],history:[],totalSeconds:0,
 room:{id:"r1",revision:7,closed:false},expiresAt:Date.now()+60000,savesUrl:"https://hub.test/jogos#saves"});

let browser;
test.before(async()=>{if(chromium)browser=await chromium.launch({channel:"chrome",args:["--disable-background-networking"]});});
test.after(async()=>browser?.close());
async function phone(t,paired=true,width=320){
 const page=await browser.newPage({viewport:{width,height:700},serviceWorkers:"block",reducedMotion:"reduce"});
 page.setDefaultTimeout(6500);
 const requests=[],errors=[];
 page.on("pageerror",err=>errors.push(err.message));
 const state={me:paired?profile():null,requests,clash:false};
 t.after(async()=>{await page.close();assert.deepEqual(errors,[]);});
 await page.route("**/*",async route=>{
  const req=route.request(),url=req.url();
  if(!url.startsWith(root))return route.abort();
  const file=url.slice(root.length).split("#")[0]||"index.html";
  if(["index.html","app.js","app.css"].includes(file)){
   const type={"app.js":"text/javascript","app.css":"text/css","index.html":"text/html"}[file];
   return route.fulfill({contentType:type+"; charset=utf-8",headers:{"Content-Security-Policy":"default-src 'self'; img-src 'self' blob: data:"},body:readFileSync(new URL("mobile/"+file,import.meta.url))});
  }
  if(!file.startsWith("api/"))return route.fulfill({status:404});
  const body=req.postDataJSON();
  requests.push({file,body,profile:req.headers()["x-bloom-profile"]});
  if(file==="api/pair")state.me=profile();
  if(!state.me)return route.fulfill({status:401,json:{}});
  if(file==="api/games")return route.fulfill({json:titles});
  if(file.startsWith("api/art/"))return route.fulfill({status:404});
  if(file==="api/logout"){state.me=null;return route.fulfill({status:204});}
  if(file==="api/action"){
   if(state.clash){state.clash=false;state.me.room.revision++;return route.fulfill({status:409,json:{}});}
   if(body.action==="favorite")state.me.favorites=body.value?[body.gameId]:[];
   if(body.action==="session"){
    state.me.totalSeconds+=body.seconds;
    state.me.history.unshift({gameId:body.gameId,id:"h1",at:Date.now(),seconds:body.seconds});
   }
  }
  return route.fulfill({json:state.me});
 });
 const visible=selector=>page.locator(selector).first().waitFor({state:"visible"});
 await page.goto(root+(paired?"":"#pair=001234"));
 return {state,page,visible};
}
test("PWA privada tem formulário, idioma, instalação e escala acessível",()=>{
 const html=readFileSync(new URL("mobile/index.html",import.meta.url),"utf8");
 assert.match(html,/lang="pt-BR"/);
 assert.match(html,/rel="manifest"[^>]*manifest.webmanifest/);
 assert.doesNotMatch(html,/user-scalable|maximum-scale|\sonclick=/i);
 assert.match(html,/autocomplete="one-time-code"/);
});
browserTest("o código no QR exige toque e a biblioteca exige confirmação da pessoa",async t=>{
 const {page,state,visible}=await phone(t,false);
 await visible("#code");
 assert.equal(await page.inputValue("#code"),"001234");
 assert.equal(await page.evaluate(()=>location.hash),"");
 assert.ok(!state.requests.some(r=>r.file==="api/pair"));
 await page.fill("#name","Celular 1");
 await page.click("#connect");
 await visible("#enter");
 assert.deepEqual(state.requests.find(r=>r.file==="api/pair").body,{code:"001234",name:"Celular 1"});
 assert.ok(!state.requests.some(r=>r.file==="api/games"));
 assert.match(await page.innerText("body"),/Pedro/);
 await page.click("#enter");await visible("#grid button");
 assert.equal(state.requests.find(r=>r.file==="api/games").profile,"Pedro");
 assert(await page.locator("#grid button").count()<100);
 assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 await page.fill("#search","acao");
 assert.equal(await page.locator("#grid button").count(),1);
 await page.fill("#search","");
 await page.selectOption("#franchise",{label:"Corrida"});
 assert.equal(await page.locator("#grid button").count(),1);
 await page.click("#grid button");
 await page.click("#star");
 await page.locator('#star[aria-pressed="true"]').waitFor();
 await page.keyboard.press("Escape");
 await page.click("#favorites");
 await visible("#grid button");
 await page.click("#grid button");await page.click("#star");
 await page.locator('#star[aria-pressed="false"]').waitFor();
 await page.keyboard.press("Escape");
 assert.equal(await page.locator("#grid button").count(),0);
 assert(await page.evaluate(()=>document.activeElement!==document.body));
 assert(await page.evaluate(()=>!localStorage.length&&!sessionStorage.length));
});
browserTest("a ficha envia só comandos da sala e o histórico exige tempo manual confirmado",async t=>{
 const {page,state,visible}=await phone(t,true,390);
 await page.click("#enter");await page.locator("#grid button").first().click();
 state.clash=true;
 await page.click("#suggest");
 await page.locator("#feedback").filter({hasText:/mudou/}).waitFor();
 await page.click("#suggest");
 await page.click("#enqueue");
 await page.click("#clear");
 await page.fill("#minutes","35");
 await page.click("#review");
 const sent=()=>state.requests.filter(r=>r.file==="api/action").map(r=>r.body);
 assert.deepEqual(sent().map(b=>b.action),["suggest","suggest","enqueue","clear"]);
 assert.equal(sent()[0].revision,7);assert.equal(sent()[1].revision,8);
 assert(sent().every(b=>b.roomId==="r1"&&/^[a-f0-9]{32}$/.test(b.requestId)));
 await page.click("#confirm");
 await page.locator("#feedback").filter({hasText:/registrad/i}).waitFor();
 assert.equal(sent().at(-1).seconds,2100);
 await page.keyboard.press("Escape");await page.click("#history");
 await visible("#recent button");
 assert.match(await page.innerText("#recent"),/35 min/);
 assert.match(await page.innerText("#recent"),/Corrida/);
 assert.equal(await page.getAttribute("#saves","href"),profile().savesUrl);
});
browserTest("a aba perde o conteúdo ao sair de foco e volta sem dados após revogação",async t=>{
 const {page,state,visible}=await phone(t);
 await page.click("#enter");await page.fill("#search","Corrida");await page.click("#grid button");
 state.me=null;
 const visibility=hidden=>page.evaluate(hidden=>{
  Object.defineProperty(document,"hidden",{value:hidden,configurable:true});
  document.dispatchEvent(new Event("visibilitychange"));
 },hidden);
 await visibility(true);
 assert(await page.evaluate(()=>!document.body.textContent.includes("Pedro")&&!document.body.textContent.includes("Corrida")&&!document.getElementById("search").value));
 await visibility(false);
 await visible("#code");
 assert.equal(await page.getAttribute("#saves","href"),null);
 assert.equal(await page.locator("#grid button").count(),0);
});
browserTest("saída explícita encerra o vínculo e não deixa o nome nem a coleção",async t=>{
 const {page,state,visible}=await phone(t);
 page.on("dialog",d=>d.accept());
 await page.click("#enter");await visible("#grid button");await page.click("#logout");
 await visible("#code");
 assert.equal(state.me,null);
 assert(!await page.evaluate(()=>document.body.textContent.includes("Pedro")));
});
browserTest("retirar a sugestão de outro aparelho explica a restrição e mantém o perfil",async t=>{
 const {page,visible}=await phone(t);
 await page.click("#enter");await page.locator("#grid button").first().click();
 await page.route(root+"api/action",route=>route.fulfill({status:403,json:{}}));
 await page.click("#clear");
 await page.locator("#feedback").filter({hasText:/deste aparelho/}).waitFor();
 await visible("#star");
});
browserTest("perda de resposta conserva o identificador do registro manual sem gravar no navegador",async t=>{
 const {page,state}=await phone(t);
 await page.click("#enter");await page.locator("#grid button").first().click();
 const payloads=[];
 await page.route(root+"api/action",route=>{
  payloads.push(route.request().postDataJSON());
  return payloads.length===1?route.abort():route.fulfill({json:state.me});
 });
 await page.fill("#minutes","10");await page.click("#review");await page.click("#confirm");
 await page.locator("#feedback").filter({hasText:/Sem confirmação/}).waitFor();
 await page.click("#confirm");
 await page.locator("#feedback").filter({hasText:/registrad/i}).waitFor();
 assert.deepEqual(payloads[0],payloads[1]);
 assert.equal(payloads[1].seconds,600);
 assert(await page.evaluate(()=>!localStorage.length&&!sessionStorage.length));
});
browserTest("a lista e a ficha cabem com fonte ampliada e preservam o foco ao fechar",async t=>{
 const {page,state}=await phone(t);
 state.me.favorites=[first.id];
 await page.click("#enter");
 await page.evaluate(()=>document.documentElement.style.fontSize="200%");
 assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 const firstButton=page.locator("#grid button").first();
 await firstButton.click();
 assert(await page.evaluate(()=>document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth));
 await page.keyboard.press("Escape");
 await page.waitForFunction(()=>document.activeElement===document.querySelector("#grid button"));
});
browserTest("entrada durante consulta pendente não impede revogação posterior",async t=>{
 const {page,state,visible}=await phone(t);
 await visible("#enter");
 const pending=Promise.withResolvers();
 await page.route(root+"api/me",route=>{pending.resolve(route);},{times:1});
 const update=page.evaluate(()=>loadIdentity(true));
 const request=await pending.promise;
 await page.click("#enter");await visible("#grid button");
 await request.fulfill({json:state.me});await update;
 state.me=null;
 await page.evaluate(()=>loadIdentity(true));await visible("#code");
 assert.equal(await page.locator("#grid button").count(),0);
});
browserTest("o retorno de uma ficha anterior não apaga a duração digitada em outro jogo",async t=>{
 const {page,state,visible}=await phone(t);
 const pending=Promise.withResolvers();
 await page.route(root+"api/action",route=>{pending.resolve(route);});
 await page.click("#enter");await page.locator("#grid button").first().click();
 await page.fill("#minutes","15");await page.click("#review");await page.click("#confirm");
 const request=await pending.promise;
 await page.keyboard.press("Escape");await page.locator("#grid button").nth(1).click();
 await page.fill("#minutes","25");await page.click("#review");
 await request.fulfill({json:state.me});
 await page.waitForFunction(()=>!writing);
 await visible("#confirm");
 assert.equal(await page.inputValue("#minutes"),"25");
 assert.equal(await page.textContent("#feedback"),"");
});
browserTest("o QR colado no código com espaçamento mantém todos os dígitos",async t=>{
 const {page,visible}=await phone(t,false);
 await visible("#code");await page.fill("#code","");
 await page.evaluate(()=>{
  const clipboardData=new DataTransfer();
  clipboardData.setData("text/plain"," 000 123 ");
  const paste=new ClipboardEvent("paste",{clipboardData,cancelable:true,bubbles:true});
  document.getElementById("code").dispatchEvent(paste);
 });
 assert.equal(await page.inputValue("#code"),"000123");
});
