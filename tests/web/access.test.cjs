const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser, start:openApp} = require("./harness.cjs");

const systems = [{name:"SNES", games:[
  {id:0, key:"s|a", name:"Teste (USA)"},
  {id:1, key:"s|b", name:"Teste (Europe)"}
]}];
let browser;
before(async () => { browser = await openBrowser(); });
after(async () => { await browser?.close(); });

const start = (t, catalog=systems) => openApp(browser, t, catalog);

test("status does not dismiss the mandatory profile or allow a launch behind it", async t => {
  const {page, send, press, launches} = await start(t);
  await send({type:"status", message:"Aviso"});
  await press("b", "menu", "y", "view");
  assert.equal(await page.locator('#plus[data-view="welcome"]').isVisible(), true);
  assert.deepEqual(await launches(), []);
});

test("missing SSD still asks who is playing, then retries without losing the profile", async t => {
  const {page, send, press} = await start(t, []);
  assert.equal(await page.locator('#plus[data-view="welcome"]').isVisible(), true);
  await press("right","a","a");
  assert.equal(await page.evaluate(()=>messages.at(-1).type), "rescan");
  await send({type:"catalog", systems, message:""});
  assert.equal(await page.locator("#plus").isVisible(), false);
  assert.equal(await page.locator("#player img").getAttribute("alt"), "Ronaldo");
});

test("keyboard and native controller move semantic focus and confirm only once", async t => {
  const {page, press, send, launches} = await start(t);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("button",{name:"Ronaldo"}).count(), 1);
  assert.match(await page.evaluate(()=>document.activeElement.textContent), /Ronaldo/);
  await page.keyboard.press("Enter");
  await press("a","a");
  await send({type:"keyboard", key:"Right"});
  assert.equal(await page.evaluate(()=>document.activeElement.getAttribute("aria-label")), "Teste (Europe) · SNES");
  await page.keyboard.press("F2");
  assert.equal(await page.locator('#plus[data-view="card"]').isVisible(), true);
  await page.keyboard.press("Escape");
  // Segurar o botão abre os detalhes, sem emendar no jogo.
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  assert.equal(await page.locator('#plus[data-view="card"]').isVisible(), true);
  assert.deepEqual(await launches(), []);
  await page.keyboard.press("Enter");
  assert.deepEqual(await launches(), [1]);
});

test("results announce the edition, View opens details, A launches the selected ID directly", async t => {
  const {page, press, launches} = await start(t);
  await press("a","y","y","down");
  assert.match(await page.locator("#plus>p").innerText(), /View.*Ficha/);
  assert.match(await page.evaluate(()=>document.activeElement.getAttribute("aria-label")||""), /Europe/);
  await press("view");
  assert.equal(await page.locator('#plus[data-view="card"]').isVisible(), true);
  assert.deepEqual(await launches(), []);
  await press("b","a");
  assert.deepEqual(await launches(), [1]);
});

test("A launches directly from results, a failure leaves the selection ready to retry", async t => {
  const {page,press, send, launches} = await start(t);
  await press("a","y","y","down","a");
  assert.deepEqual(await launches(), [1]);
  await send({type:"status",message:"Abrindo…"});
  await send({type:"launchFailed", id:1, attempt:await attempt(page), message:"Erro"});
  await send({type:"status",message:"Erro"});
  await press("a");
  assert.deepEqual(await launches(), [1,1]);
});

test("the game preview in Biblioteca completa opens the details with A and only then plays", async t => {
  const {page, press, launches} = await start(t);
  await press("a","a","left","up","up","right","right");
  assert.match(await page.locator("#browse-action").innerText(), /Detalhes/);
  await press("a");
  assert.equal(await page.locator('#plus[data-view="card"]').isVisible(), true);
  assert.deepEqual(await launches(), []);
  await press("a");
  assert.deepEqual(await launches(), [1]);
});

test("no results warning is painted above the search keyboard", async t => {
  const {page, press} = await start(t);
  await press("a","y","right","a","y");
  assert.match(await page.locator("#status").innerText(), /Nenhum/);
  assert.equal(await page.locator("#status").evaluate(node=>{
    const rect = node.getBoundingClientRect();
    return document.elementFromPoint(rect.x+rect.width/2, rect.y+rect.height/2) === node;
  }),true);
});

test("the preview shows the region before launch even if two games have the same short title", async t => {
  const {page, press, send} = await start(t);
  await press("a","a","left","up","up","right","right");
  assert.match(await page.locator("#platforms .focused").innerText(), /Europe/);
  await press("a","a");
  await send({type:"launched",id:1,attempt:await attempt(page)});
  await send({type:"active",active:false});
  await send({type:"active",active:true});
  await press("a");
  assert.match(await page.locator("#platforms .focused").innerText(), /Europe/);
  await press("b");
  assert.match(await page.locator("#caption").innerText(), /Europe/);
  assert.equal(await page.locator("#home-actions").isVisible(), true);
});

for (const index of [0,1]) {
  test("removing favorite " + index + " refreshes the cover and A uses the remaining game", async t => {
    const {page, press, launches} = await start(t);
    await page.evaluate(()=>localStorage.setItem("favorites", JSON.stringify(["s|a","s|b"])));
    await press("a","a","left","up","right");
    if (index) await press("right");
    await press("view","down","down","a","b");
    assert.equal(await page.locator("#platforms .game-preview").count(),1);
    assert.match(await page.locator("#platforms .focused").innerText(), index ? /USA/ : /Europe/);
    await press("a","a");
    assert.deepEqual(await launches(),[1-index]);
  });
}

test("removing the last favorite returns focus to the category and A has no target", async t => {
  const {page, press, launches} = await start(t);
  await page.evaluate(()=>localStorage.setItem("favorites", JSON.stringify(["s|a"])));
  await press("a","a","left","up","right","view","down","down","a","b");
  assert.equal(await page.locator("#platforms .game-preview").count(),0);
  assert.match(await page.evaluate(()=>document.activeElement.textContent), /Favoritos/);
  await press("a","view");
  assert.deepEqual(await launches(),[]);
});

const cartridge = [{name:"SNES",games:[
  {id:0,key:"s|rom/Teste.zip",name:"Teste (USA)"}
]}];
const extraData = {
  party:{url:"http://example.invalid"},
  tags:{"s|Teste":[2]},
  saves:[{name:"s|Teste",date:"2026-01-02",thumb:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xz6QAAAAASUVORK5CYII="}],
  asOf:"2026-01-02"
};
const doctorKeys = ["down","a","down","down","down","a"];

async function withExtras(t, catalog=cartridge) {
  const app = await start(t, catalog);
  await app.send({type:"catalog",systems:catalog,extras:JSON.stringify(extraData),message:""});
  return app;
}

test("Festa asks before any launch from search, card, Doctor, library and Saves even after leaving the party panel", async t => {
  const {page,press,launches} = await withExtras(t);
  await press("right","right","right","a","b","y","y","a");
  assert.deepEqual(await launches(),[]);
  assert.equal(await page.locator("#plus").getAttribute("data-view"),"sharedSaves");
  await press("b","view","a","b");
  assert.doesNotMatch(await page.locator("#plus").innerText(),/Bloom Doctor/);
  assert.deepEqual(await launches(),[]);
  await press("menu","a","a","a");
  assert.deepEqual(await launches(),[]);
  await page.evaluate(()=>{closePanel();changePage(0);draw();});
  await press("down","left","left","left","a","a");
  assert.equal(await page.locator("#saves").isVisible(),false);
  assert.match(await page.locator("#status").innerText(), /Festa.*save/i);
  assert.deepEqual(await launches(),[]);
  assert.equal(await page.evaluate(()=>localStorage.getItem("Festa:records")),null);
});

test("a party pick from the phone cannot dispatch through a personal profile or its save shortcut", async t => {
  const {page,send,press,launches} = await withExtras(t);
  await press("a","down","right","right","a","down","down","down","a");
  await send({type:"partyState",state:{ranking:[],poll:{choices:[]},tally:[],selection:{title:"Teste",system:"SNES"}}});
  await press("a","a");
  assert.equal(await page.locator('#plus[data-view="sharedSaves"]').isVisible(),true);
  assert.deepEqual(await launches(),[]);
  await press("b","rt");
  assert.doesNotMatch(await page.locator("#plus").innerText(),/Ver saves|Ver capturas/);
});

test("personal launch warns about shared saves and preserves direct play", async t => {
  const {page,press,launches} = await withExtras(t);
  await press("a","down","left","left","left","a");
  assert.match(await page.locator("#saves").innerText(),/saves compartilhados/i);
  await press("a");
  assert.deepEqual(await launches(),[0]);
  assert.match(await page.locator("#status").innerText(),/saves compartilhados/i);
});

test("ambiguous save names require selecting a file before dispatch", async t => {
  const {page,press,launches} = await withExtras(t,[{name:"SNES",games:[
    ...cartridge[0].games,{id:1,key:"s|rom/Teste.sfc",name:"Teste (USA)"}
  ]}]);
  await press("a","down","left","left","left","a","a");
  assert.deepEqual(await launches(),[]);
  assert.match(await page.locator("#plus").innerText(),/Teste\.zip/);
  assert.match(await page.locator("#plus").innerText(),/Teste\.sfc/);
  await press("down","a");
  assert.deepEqual(await launches(),[1]);
});

const attempt = page => page.evaluate(()=>messages.filter(m=>m.type==="launch").at(-1).attempt);
const read = (page,key) => page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);

test("acceptance and spurious active do not start a session; player confirmation credits the original profile once", async t => {
  const {page,press,send} = await start(t);
  await press("right","a","y","y","down","a");
  const token = await attempt(page);
  assert.equal(await page.evaluate(()=>window.isSecureContext),true);
  assert.match(token,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal((await read(page,"Ronaldo:records"))["s|b"].outcome,"attempt");
  await send({type:"launched",id:1,attempt:token});
  await send({type:"active",active:true});
  assert.equal((await read(page,"Ronaldo:records"))["s|b"].outcome,"accepted");
  assert.equal(await read(page,"Ronaldo:sessions"),null);
  assert.equal(await read(page,"Ronaldo:recent"),null);
  await send({type:"active",active:false});
  await send({type:"active",active:true});
  await send({type:"select",attempt:token,id:1});
  assert.equal((await read(page,"Ronaldo:records"))["s|b"].outcome,"returned");
  assert.equal(await read(page,"Ronaldo:sessions"),null);
  assert.equal(await page.locator('#plus[data-view="outcome"]').isVisible(),true);
  await press("a");
  await send({type:"select",attempt:token,id:1});
  const history = await read(page,"Ronaldo:sessions");
  assert.equal(history.length,1);
  assert.equal(history[0].attempt,token);
  assert.equal(history[0].key,"s|b");
  assert.equal((await read(page,"Ronaldo:records"))["s|b"].confirmed,1);
  assert.equal(await read(page,"sessions"),null);
  assert.deepEqual(await read(page,"Ronaldo:recent"),["s|b"]);
  assert.match(await page.evaluate(()=>document.activeElement.getAttribute("aria-label")||""), /Europe/);
});

test("failed dispatch stays retryable and late events from the same file cannot certify another attempt", async t => {
  const {page,press,send} = await start(t);
  await press("a","y","y","a");
  const first = await attempt(page);
  await send({type:"launchFailed",id:0,attempt:first,message:"Emulador indisponível"});
  assert.equal((await read(page,"records"))["s|a"].failure,"Emulador indisponível");
  await press("a");
  const next = await attempt(page);
  assert.notEqual(first,next);
  await send({type:"launched",id:0,attempt:first});
  await send({type:"select",id:0,attempt:first});
  assert.equal((await read(page,"records"))["s|a"].outcome,"attempt");
  await send({type:"select",id:0,attempt:next});
  await send({type:"launched",id:0,attempt:next});
  await press("down","a");
  const record = (await read(page,"records"))["s|a"];
  assert.equal(record.issue,"Tela preta");
  assert.ok(record.testedAt);
  assert.equal(await read(page,"sessions"),null);
  assert.equal(await read(page,"recent"),null);
});

test("a Doctor retest returns to the report and never awards play credit", async t => {
  const {page,press,send} = await start(t);
  await press("a","y","y","down","view",...doctorKeys,"down","a");
  const token = await attempt(page);
  await send({type:"launched",id:1,attempt:token});
  await send({type:"select",attempt:token,id:1});
  assert.match(await page.locator("#plus").innerText(), /teste.*funcionou/is);
  await press("a");
  assert.equal(await page.locator('#plus[data-view="report"]').isVisible(),true);
  assert.match(await page.evaluate(()=>document.activeElement.textContent),/Testar de novo/);
  const r = (await read(page,"records"))["s|b"];
  assert.equal(r.tested,"Funciona");
  assert.equal(r.confirmed,undefined);
  assert.equal(await read(page,"sessions"),null);
  assert.equal(await read(page,"recent"),null);
});

test("only a correlated cold return restores the edition by key after catalog reorder", async t => {
  const {page,press,send} = await start(t);
  await press("right","a","y","y","down","a");
  const token = await attempt(page);
  await send({type:"launched",id:1,attempt:token});
  await page.reload();
  const catalog = [{name:"SNES",games:[{...systems[0].games[1],id:0}]}];
  await send({type:"catalog",systems:catalog,returnedAttempt:token,message:""});
  assert.equal(await page.locator('#plus[data-view="outcome"]').isVisible(),true);
  assert.match(await page.locator("#plus").innerText(), /Europe/);
  await press("a");
  assert.deepEqual(await read(page,"Ronaldo:recent"),["s|b"]);
  await page.reload();
  await send({type:"catalog",systems:catalog,returnedAttempt:token,message:""});
  assert.equal(await page.locator('#plus[data-view="welcome"]').isVisible(),true);
});

test("an ordinary restart never resumes a pending launch or credits another player", async t => {
  const {page,press,send} = await start(t);
  await press("a","y","y","a");
  const token = await attempt(page);
  await send({type:"launched",id:0,attempt:token});
  await page.reload();
  await send({type:"catalog",systems,message:""});
  assert.equal(await page.locator('#plus[data-view="welcome"]').isVisible(),true);
  await press("right","a");
  await send({type:"select",attempt:token,id:0});
  assert.equal(await page.locator("#plus").isVisible(),false);
  assert.equal(await read(page,"Ronaldo:sessions"),null);
  assert.equal(await read(page,"sessions"),null);
});

test("Festa hides screenshots, the album, save index metadata and resume actions", async t => {
  const {page,press} = await withExtras(t);
  await press("right","right","right","a","b","y","y","view");
  const panel = page.locator("#plus");
  await press("rt");
  assert.doesNotMatch(await panel.innerText(),/Ver saves|Ver capturas/);
  await page.evaluate(()=>showPanel("personal"));
  assert.match(await panel.innerText(),/Minha coleção/);
  assert.doesNotMatch(await panel.innerText(),/Álbum de memórias/);
  await press("menu","menu");
  assert.doesNotMatch(await panel.innerText(),/retomada/);
  await press("down","down","down","a");
  assert.match(await panel.innerText(),/Sistema/);
  assert.doesNotMatch(await panel.innerText(),/Saves conferidos|WebDAV|retomada/);
});

test("Festa never puts personal save thumbnails on the idle screen", async t => {
  const {page,press} = await withExtras(t);
  await page.clock.install();
  await page.evaluate(()=>localStorage.setItem("Festa:style",JSON.stringify({idle:"2 min"})));
  await press("right","right","right","a","b");
  await page.clock.fastForward(121000);
  assert.equal(await page.locator("#rest").isVisible(),false);
});

test("while native dispatch is pending even B and profile clicks cannot abandon the request",async t=>{
  const {page,press,send,launches} = await start(t);
  await press("a","y","y","a");
  const token = await attempt(page);
  await press("b","menu","up","down","a","a");
  await page.evaluate(()=>document.querySelector("#player").click());
  assert.deepEqual(await launches(),[0]);
  assert.equal(await page.locator('#plus[data-view="results"]').isVisible(),true);
  await send({type:"launchFailed",id:0,attempt:token,message:"Falhou"});
  assert.equal((await read(page,"records"))["s|a"].failure,"Falhou");
  await press("a");
  assert.deepEqual(await launches(),[0,0]);
});

test("returning from a game that never answered gives the controller back",async t=>{
  const {page,press,send,launches} = await start(t);
  await press("a");
  await page.evaluate(()=>launchGame(all[0]));
  const first = await attempt(page);
  await send({type:"active",active:false});
  await press("down");
  await send({type:"active",active:true});
  await press("down","left","a");
  assert.equal(await page.locator("#plus").isVisible(),false,"waits briefly for a late answer");
  await page.evaluate(()=>{pendingLaunch.returnedAt -= 2000;});
  await press("down","left","a");
  assert.equal(await page.locator("#plus").getAttribute("data-view"),"personal");
  assert.match(await page.locator("#status").innerText(),/não respondeu/);
  assert.equal(await read(page,"pending-launch"),null);
  await send({type:"launched",id:0,attempt:first});
  assert.equal(await page.locator("#plus").getAttribute("data-view"),"personal");
  assert.equal((await launches()).length,1);
});

test("a party card cannot display or modify personal favorites, ratings or completion medals",async t=>{
  const {page,press} = await withExtras(t);
  await page.evaluate(()=>{
    localStorage.setItem("records",JSON.stringify({"s|rom/Teste.zip":{stage:"Zerado",rating:5}}));
    localStorage.setItem("favorites",JSON.stringify(["s|rom/Teste.zip"]));
  });
  await press("a","down","right","right","a","a");
  const view = page.locator('#plus[data-view="card"]');
  assert.equal(await view.isVisible(),true);
  assert.doesNotMatch(await view.innerText(),/favorit|Zerado|5 \/ 5|Avaliação|Progresso|Bloom Doctor/i);
  await press("down","a","b");
  assert.deepEqual(await read(page,"favorites"),["s|rom/Teste.zip"]);
  assert.deepEqual(await read(page,"records"),{"s|rom/Teste.zip":{stage:"Zerado",rating:5}});
});

const screen = (revision=3, id="sala") => ({
  room:{id,revision,closed:false,target:"switch",members:[{id:"p",name:"Ana",icon:1},{id:"q",name:"Beto",icon:2}],
    queue:[{id:"q1",game:{id:"g1",title:"Corrida",system:"SNES"}}],
    history:[{id:"h1",winner:"Ana",at:1700000000000,target:"xbox",kind:"point",game:{title:"Futebol",system:"SNES"}}]},
  ranking:[["Ana",2]],poll:{choices:[{id:"g2",title:"Teste",system:"SNES"}]},tally:[1]
});
async function roomTV(t) {
  const app=await withExtras(t);
  await app.press("right","right","right","a","down","down","down","a");
  assert.equal(await app.page.locator("#plus").getAttribute("data-view"),"score");
  assert.ok(await app.page.evaluate(()=>messages.some(m=>m.type==="party")));
  return {...app,publish:state=>app.send({type:"partyState",state}),panel:app.page.locator("#plus")};
}

test("TV shows the destination, queue and manual results without dispatching a game",async t=>{
  const {press,publish,panel,launches}=await roomTV(t);
  await publish(screen());
  const body=await panel.innerText();
  assert.match(body,/Switch/);
  assert.match(body,/Ana.*2/);
  assert.match(body,/Corrida/);
  assert.match(body,/Futebol/);
  assert.match(body,/\d{2}:\d{2}/);
  await press("down","a","a");
  assert.deepEqual(await launches(),[]);
});

test("TV keeps the last score and focused control on failure and duplicate updates",async t=>{
  const {page,press,publish,panel}=await roomTV(t);
  await publish(screen());
  await press("down");
  await page.evaluate(()=>window.previousFocus=document.activeElement);
  await publish();
  assert.match(await panel.innerText(),/Reconectando/);
  assert.match(await panel.innerText(),/Ana.*2/);
  assert.equal(await page.evaluate(()=>document.activeElement===window.previousFocus),true);
  await publish({...screen(),room:{id:"sala",revision:3,history:null}});
  assert.match(await panel.innerText(),/Reconectando/);
  await publish(screen());
  assert.doesNotMatch(await panel.innerText(),/Reconectando/);
  assert.equal(await page.evaluate(()=>document.activeElement===window.previousFocus),true);
  await publish({...screen(4),poll:{choices:[]},tally:[]});
  assert.match(await page.evaluate(()=>document.activeElement.textContent),/Corrida/);
});

test("a late response cannot revive a closed room or replace a new room",async t=>{
  const {publish,panel}=await roomTV(t);
  await publish(screen());
  await publish({...screen(2),ranking:[["Beto",8]]});
  assert.match(await panel.innerText(),/Ana.*2/);
  const closed=screen(4);closed.room.closed=true;
  await publish(closed);
  await publish(screen(3));
  assert.match(await panel.innerText(),/encerrada/i);
  assert.doesNotMatch(await panel.innerText(),/Ana|Corrida|Futebol/);
  const fresh=screen(0,"nova");fresh.room.target="android";
  await publish(fresh);
  await publish(screen(4));
  assert.match(await panel.innerText(),/Android/);
});

test("a legacy host QR never appears on the TV, including Pedro's personal profile",async t=>{
  const {page,send,press}=await start(t,cartridge);
  await send({type:"catalog",systems:cartridge,extras:JSON.stringify({...extraData,party:{
    url:"http://example.invalid",host:"/master.svg",qr:"/party.svg"
  }})});
  await press("a","down","right","right","a");
  const panel=page.locator("#plus");
  assert.doesNotMatch(await panel.innerText(),/Organizar pelo celular/);
  assert.match(await panel.innerText(),/convite/i);
  assert.equal(await page.evaluate(()=>Object.hasOwn(party,"host")),false);
  assert.equal(await panel.locator('img[src="/master.svg"]').count(),0);
});

test("score tabs show zero points, finished matches and a long queue across pages",async t=>{
  const {page,panel,publish,press,launches}=await roomTV(t);
  const data=screen();
  data.room.queue=Array.from({length:9},(_,i)=>({id:String(i),game:{title:"Fila "+i,system:"SNES"}}));
  data.room.history.push({id:"h2",at:1700000001000,winner:"Beto",target:"phone",kind:"point"});
  await publish(data);
  await press("rt");
  assert.match(await page.evaluate(()=>document.activeElement.textContent),/Fila 5/);
  await press("rb");
  assert.match(await panel.locator(".plus-list").innerText(),/Beto\s+0 vitórias/);
  await press("rb");
  assert.match(await panel.locator(".plus-list").innerText(),/Beto\s+Celular/);
  assert.match(await page.evaluate(()=>document.activeElement.textContent),/Beto/);
  await press("a","lb","a");
  assert.deepEqual(await launches(),[]);
});

test("stale replies cannot clear the offline warning after reopening the score",async t=>{
  const {panel,publish,press}=await roomTV(t);
  await publish(screen());
  await publish();
  await publish(screen(2));
  await press("b","a");
  assert.match(await panel.innerText(),/Reconectando/);
});

test("an unexpected payload cannot replace the last valid ranking or put HTML in the DOM",async t=>{
  const {page,panel,publish}=await roomTV(t);
  const data=screen();
  data.room.queue[0].game.title="<img src='missing' onerror='window.injected=true'>";
  await publish(data);
  assert.equal(await panel.locator("img").count(),0);
  assert.equal(await page.evaluate(()=>window.injected),undefined);
  await publish({...screen(5),ranking:[["Beto",-1]]});
  assert.match(await panel.innerText(),/Reconectando/);
  assert.match(await panel.innerText(),/Ana.*2/);
});

test("companion snapshot after a Switch handoff shows the same 2–0 on the Xbox",async t=>{
  const {init,apply,snapshot}=await import("../../companion/room.mjs");
  const {publish,panel,press,launches}=await roomTV(t);
  const pool=[{title:"Teste",id:"game",system:"SNES"}];
  let now=1700000000000;
  let saved=init(null,pool,now);
  const act=(action,value)=>apply(saved,{host:true},{
    action,value,roomId:saved.room.id,revision:saved.room.revision,
    requestId:String(now++).padStart(32,"0")
  },{pool,games:new Map([["game",pool[0]]])},now);
  act("add",{name:"Ana",icon:1});
  act("add",{name:"Beto",icon:2});
  act("transfer","switch");
  act("select","game");
  await publish(snapshot(saved,{},now,true));
  await publish();
  act("point",saved.room.members[0].id);
  act("point",saved.room.members[0].id);
  saved=init(JSON.parse(JSON.stringify(saved)),pool,now);
  act("transfer","xbox");
  await publish(snapshot(saved,{},now,true));
  assert.match(await panel.innerText(),/Destino · Xbox/);
  await press("rb");
  assert.match(await panel.locator(".plus-list").innerText(),/Ana\s+2 vitórias\s+Beto\s+0 vitórias/);
  await press("rb");
  assert.equal(await panel.locator(".plus-item").count(),2);
  assert.match(await panel.locator(".plus-list").innerText(),/Ana · Teste\s+Switch/);
  act("end");
  await publish(snapshot(saved,{},now,true));
  assert.doesNotMatch(await panel.innerText(),/Ana|Beto/);
  assert.deepEqual(await launches(),[]);
});

test("TV safe area keeps a full queue, scoreboard and gamepad hints visible at large text",async t=>{
  const {page,publish,press}=await roomTV(t);
  await page.evaluate(()=>document.documentElement.dataset.size="Grande");
  const data=screen();
  data.room.queue=Array.from({length:10},(_,i)=>({id:String(i),game:{title:"Jogo ".repeat(22),system:"SNES"}}));
  data.t={waiting:["Nome muito longo ".repeat(3),"Outro nome ".repeat(4)]};
  data.ranking=[["Ana".repeat(8),30],["Beto".repeat(6),20],["Carla".repeat(4),10]];
  await publish(data);
  for(const [width,height] of [[1280,720],[1920,1080]]){
    await page.setViewportSize({width,height});
    await press("rt");
    const overflows=await page.evaluate(()=>[...document.querySelectorAll("#plus,.plus-side,.plus-list,.plus-head,#plus>p,.plus-item")].filter(
      el=>el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1
    ).map(el=>el.className||el.tagName));
    assert.deepEqual(overflows,[]);
  }
});

test("resuming the Xbox keeps the score but waits for fresh confirmation before saying connected",async t=>{
  const {page,send,publish,panel}=await roomTV(t);
  await publish(screen());
  await send({type:"active",active:false});
  const count=()=>page.evaluate(()=>messages.filter(m=>m.type==="party").length);
  const before=await count();
  await send({type:"active",active:true});
  assert.ok(await count()>before);
  assert.match(await panel.innerText(),/Reconectando/);
  assert.match(await panel.innerText(),/Ana.*2/);
  await publish(screen());
  assert.match(await panel.innerText(),/Conectado/);
});

const appearance = ["menu","down","a"];
const music = ["menu","down","down","a"];
const musicRow = ["down"];
const soundtrack = page => page.evaluate(() => {
  const state = messages.filter(m=>m.type==="ambient").at(-1);
  return state.enabled ? state.track : "off";
});
const theme = page => page.locator("html").getAttribute("data-theme");

test("settings never repeat a dock shortcut and keep every preference in one place", async t => {
  const {page,press} = await start(t);
  await press("a","menu");
  const dock = await page.locator("#dock button").evaluateAll(list=>list.map(b=>b.getAttribute("aria-label")));
  const names = () => page.locator("#plus .plus-item strong").allInnerTexts();
  assert.equal(await page.locator("#panel-title").innerText(),"Ajustes");
  assert.equal(dock.at(-1),"Ajustes");
  const settings = await names();
  assert.deepEqual(settings,["Perfis e avatar","Aparência","Som e música","Sistema e SSD","Bloom Doctor","Conquistas e retomada","Primeiros passos"]);
  for (const name of dock) assert.ok(!settings.includes(name),name);
  await press("down","a");
  assert.deepEqual(await names(),["Tema","Destaque","Fundo","Contraste","Zoom do texto","Animações"]);
  await press("up","up","up","up","up","up","down","down","down","down","down","right");
  assert.equal(await page.locator("html").getAttribute("data-motion"),"on");
  assert.equal((await read(page,"bloom-settings")).motion,true);
  await press("b","down","a");
  assert.deepEqual(await names(),["Sons da interface","Música ambiente"]);
  await press("b","down","a");
  assert.deepEqual(await names(),["Descanso de tela","Reler SSD","Diagnóstico do Xbox"]);
});

test("automatic theme and music follow the console clock at 07:00 and 21:00", async t => {
  const {page,press,send} = await start(t);
  await page.clock.install({time:new Date(2026,0,1,6,59,50)});
  await page.reload();
  await send({type:"catalog",systems,message:""});
  assert.equal(await soundtrack(page),"off");
  await press("a");
  assert.equal(await theme(page),"dark");
  assert.equal(await soundtrack(page),"noite");
  await page.clock.fastForward(15000);
  assert.equal(await theme(page),"light");
  assert.equal(await soundtrack(page),"dia");
  await page.clock.fastForward(14*3600000);
  assert.equal(await theme(page),"dark");
  assert.equal(await soundtrack(page),"noite");
});

test("each place has its music, quick visits keep the current one and missing recordings fall back", async t => {
  const {page,press,send} = await start(t);
  await page.clock.install({time:new Date(2026,0,1,10)});
  await page.reload();
  await send({type:"catalog",systems,message:""});
  await press("a");
  assert.equal(await soundtrack(page),"dia");
  const visit = async place => {
    await page.evaluate(name=>{closePanel();browse.hidden=saves.hidden=true;
      if(name==="saves")saves.hidden=false;if(name==="browse")browse.hidden=false;if(name==="party")showPanel("party");},place);
  };
  await visit("browse");
  await page.clock.fastForward(300);
  assert.equal(await soundtrack(page),"dia");
  await visit("home");
  await page.clock.fastForward(1000);
  assert.equal(await soundtrack(page),"dia");
  for (const [place,track] of [["browse","biblioteca"],["saves","saves"],["party","party"],["home","dia"]]) {
    await visit(place);
    await page.clock.fastForward(1000);
    assert.equal(await soundtrack(page),track);
  }
  await visit("saves");
  await page.clock.fastForward(1000);
  await send({type:"musicUnavailable",track:"saves"});
  assert.equal(await soundtrack(page),"dia");
  await send({type:"musicUnavailable",track:"dia"});
  assert.equal(await soundtrack(page),"off");
  assert.doesNotMatch(await page.locator("#status").innerText(),/tocar|Faixa/);
});

test("manual theme, music and muted effects survive a profile round trip independently", async t => {
  const {page,press,send} = await start(t);
  await page.clock.setFixedTime(new Date(2026,0,1,23));
  await press("a",...appearance);
  assert.match(await page.locator("#plus .focused").innerText(),/Automático/);
  await press("right","menu",...music,"a","menu");
  assert.equal(await theme(page),"light");
  await page.evaluate(()=>{messages.length=0;});
  await press(...music,...musicRow,"right","right");
  assert.equal(await soundtrack(page),"ssd");
  assert.equal(await page.evaluate(()=>messages.some(m=>m.type==="sound")),false);
  await send({type:"active",active:false});
  assert.equal(await soundtrack(page),"off");
  await send({type:"active",active:true});
  assert.equal(await soundtrack(page),"ssd");
  await press("menu","up","down","a");
  assert.equal(await theme(page),"dark");
  assert.equal(await soundtrack(page),"noite");
  await press("up","a");
  assert.equal(await theme(page),"light");
  assert.equal(await soundtrack(page),"ssd");
  await press(...music,...musicRow,"left");
  assert.equal(await soundtrack(page),"off");
});

test("older music choices keep working and wait for the profile", async t => {
  const {page,press,send} = await start(t);
  const reopen = async music => {
    await page.evaluate(choice=>{
      localStorage.setItem("active-profile",JSON.stringify("Ronaldo"));
      localStorage.setItem("Ronaldo:style",JSON.stringify({music:choice,accent:"Uva"}));
      localStorage.setItem("Ronaldo:bloom-settings",JSON.stringify({theme:"dark",sound:false}));
    },music);
    await page.reload();
    await send({type:"catalog",systems,message:""});
  };
  await reopen("Easy Lemon");
  await press("a");
  assert.match(await soundtrack(page),/^(dia|noite)$/);
  await reopen("Ligada");
  assert.equal(await soundtrack(page),"off");
  assert.notEqual(await page.locator("html").getAttribute("data-accent"),"Uva");
  await press("a");
  assert.equal(await soundtrack(page),"ssd");
  assert.equal(await page.locator("html").getAttribute("data-accent"),"Uva");
  await press(...music,...musicRow);
  assert.match(await page.locator("#plus .focused").innerText(),/SSD/);
});

test("large text reaches settings and hints, high contrast suppresses wallpaper until reset", async t => {
  const {page,press} = await start(t);
  const size = selector => page.locator(selector).first().evaluate(e=>parseFloat(getComputedStyle(e).fontSize));
  const background = () => page.locator("body").evaluate(e=>getComputedStyle(e).backgroundImage);
  await press("a",...appearance,"down","down","right","right","right","right");
  assert.match(await background(),/wallpaper/);
  const small = await size("#plus .plus-item small");
  const hint = await size("#plus>p");
  await press("down","right","down","right");
  assert.equal(await background(),"none");
  assert.ok(await size("#plus .plus-item small")>small);
  assert.ok(await size("#plus>p")>hint);
  await press("up","left");
  assert.match(await background(),/wallpaper/);
  await press("menu","up","down","a");
  assert.equal(await page.locator("html").getAttribute("data-size"),"");
});

test("a missing track warns only its listener and switching profiles clears active audio", async t => {
  const {page,press,send} = await start(t);
  await press("a",...music,...musicRow,"left");
  await send({type:"musicUnavailable",track:"ssd"});
  assert.match(await page.locator("#status").innerText(),/music.wav/);
  await press("menu","up","down","a");
  assert.equal(await page.evaluate(()=>messages.filter(m=>m.type==="ambient").at(-1).reset),true);
  await send({type:"musicUnavailable",track:"ssd"});
  assert.doesNotMatch(await page.locator("#status").innerText(),/music.wav/);
});

const remembered = async (t, profile, sessions) => {
  const started = await start(t);
  const {page,send} = started;
  await page.clock.setFixedTime(new Date(2026,11,20,15));
  await page.evaluate(([name,list])=>localStorage.setItem(name==="Pedro"?"sessions":name+":sessions",JSON.stringify(list)),[profile,sessions]);
  await page.reload();
  await send({type:"catalog",systems,message:""});
  return started;
};
const local = (...date) => new Date(...date).getTime();
const open = (page,kind) => page.evaluate(k=>showPanel(k),kind);

test("calendar moves by day and month and opens only the chosen day of this profile", async t => {
  const {page,press} = await remembered(t,"Ronaldo",[
    {key:"s|b",attempt:"1",start:local(2026,11,13,20),duration:25*60000},
    {key:"s|a",attempt:"2",start:local(2026,10,30,20),duration:70*60000},
    {key:"s|a",start:local(2026,11,13,21),duration:60000}
  ]);
  const focused = () => page.locator("#plus .focused").getAttribute("aria-label");
  await press("right","a");
  await open(page,"calendar");
  assert.match(await page.locator("#panel-title").innerText(),/dezembro de 2026/i);
  assert.equal(await page.locator("#plus .plus-item").count(),31);
  assert.match(await focused(),/^20 de dezembro.*sem partidas/);
  await press("up");
  assert.match(await focused(),/^13 de dezembro.*1 partida.*25 min/);
  await press("a");
  assert.match(await page.locator("#plus").innerText(),/Teste \(Europe\)/);
  assert.doesNotMatch(await page.locator("#plus .plus-list").innerText(),/Teste \(USA\)/);
  await press("b","lb");
  assert.match(await page.locator("#panel-title").innerText(),/novembro de 2026/i);
  assert.match(await page.locator("#plus .plus-side").innerText(),/1 h 10 min/);
  await press("rb","rb");
  assert.match(await page.locator("#panel-title").innerText(),/dezembro de 2026/i);
  const box = await page.locator("#plus .plus-list").evaluate(e=>e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1);
  assert.equal(box,true);
});

test("another profile and the party never see personal memories", async t => {
  const {page,press} = await remembered(t,"Ronaldo",[{key:"s|b",attempt:"1",start:local(2026,11,13,20),duration:60000}]);
  await press("a");
  await open(page,"calendar");
  assert.match(await page.locator("#plus .plus-side").innerText(),/Nenhuma partida/);
  await page.evaluate(()=>switchProfile("Festa"));
  for (const kind of ["calendar","bests","history","medals"]) {
    await open(page,kind);
    assert.equal(await page.locator("#plus").getAttribute("data-view"),"party",kind);
  }
});

test("records show the longest session and ignore games missing from the SSD", async t => {
  const {page,press} = await remembered(t,"Pedro",[
    {key:"s|b",attempt:"1",start:local(2026,11,13,20),duration:25*60000},
    {key:"sumiu",attempt:"2",start:local(2026,11,14,20),duration:90*60000}
  ]);
  await press("a");
  await open(page,"bests");
  const content = await page.locator("#plus").innerText();
  assert.match(content,/Maior sessão[\s\S]*1 h 30 min/);
  assert.match(content,/Jogo fora do SSD/);
  assert.match(content,/Dias seguidos[\s\S]*2/);
});

test("button names follow the controller in use, on fixed and rebuilt hints", async t => {
  const {page, send, press} = await start(t);
  const keys = selector => page.locator(selector+" kbd").allInnerTexts();
  await send({type:"input", key:"right", pad:"playstation", model:"DualSense"});
  assert.deepEqual(await keys("#plus>p"), ["✕"]);
  await send({type:"input", key:"a", pad:"playstation"});
  assert.deepEqual(await keys("footer"), ["Create","Options","L2","R2","△","○","□","✕"]);
  // Picking up the Xbox controller repaints what is already on screen.
  await send({type:"input", key:"right", pad:"xbox"});
  assert.deepEqual(await keys("footer"), ["View","Menu","LT","RT","Y","B","X","A"]);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator("#confirm kbd").textContent(), "Enter");
  await press("right");
  assert.equal(await page.locator("#confirm kbd").textContent(), "A");
});

test("the chosen button names survive a profile change and beat the adapter's report", async t => {
  const {page, press} = await start(t);
  await press("a","down","right","a");
  assert.equal(await page.locator('#plus[data-view="pad"]').isVisible(), true);
  await press("right","right","right");
  assert.equal(await page.evaluate(()=>localStorage.getItem("pad")), '"nintendo"');
  assert.deepEqual(await page.locator("#plus>p kbd").allInnerTexts(), ["B","A"]);
  await press("b","up","up","right","a");
  assert.equal(await page.locator("#confirm kbd").textContent(), "B");
});

test("the button test lights each press and only leaves with B twice", async t => {
  const {page, press} = await start(t);
  await press("a","down","right","a","down","a");
  const lit = () => page.locator("#plus .lit").allInnerTexts();
  for (const [key,name] of [["x","X"],["lt","LT"],["menu","Menu"],["up","↑"],["b","B"],["a","A"]]) {
    await press(key);
    assert.deepEqual(await lit(), [name]);
  }
  assert.equal(await page.getByText("Nada por aqui").count(), 0);
  await press("b","b");
  assert.equal(await page.locator('#plus[data-view="pad"]').isVisible(), true);
});

test("a mod opens from the original card and launches its own file", async t => {
  const {page, press, launches} = await start(t, [{name:"NES", games:[
    {id:0, key:"NES|a", name:"Mario", base:""},
    {id:1, key:"NES|m", name:"Mario em dupla", base:"NES|a", kind:"Coop e multiplayer"}
  ]}]);
  await press("a","down");
  await page.evaluate(() => openCard(all[0]));
  await press("down","a");
  assert.equal(await page.locator("#panel-title").textContent(), "Mods de Mario");
  await press("a");
  assert.match(await page.locator("#plus .details").textContent(), /Mario em dupla.*Mod de Mario.*Coop/);
  await press("a");
  assert.deepEqual(await launches(), [1]);
});

test("Menu removes a recent game only for this profile without launching it", async t => {
  const {page,press,launches}=await start(t);
  await page.evaluate(()=>{
    localStorage.setItem("recent",JSON.stringify(["s|a","s|b"]));
    localStorage.setItem("Ronaldo:recent",JSON.stringify(["s|a"]));
  });
  await press("a","menu");
  assert.match(await page.locator("#plus").innerText(),/Tirar dos recentes/);
  await press("down","down","a");
  assert.deepEqual(await read(page,"recent"),["s|b"]);
  assert.deepEqual(await read(page,"Ronaldo:recent"),["s|a"]);
  assert.deepEqual(await launches(),[]);
});
