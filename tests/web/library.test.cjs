"use strict";
const {test,before,after} = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser,start} = require("./harness.cjs");

let browser;
before(async()=>{browser=await openBrowser();});
after(()=>browser.close());

const game = (arquivo,titulo,bytes=2000000000) => ({console:"snes",arquivo,titulo,bytes});
const mario = game("Mario (USA).sfc","Mario (USA)");
const kirby = game("Kirby.sfc","Kirby");
const ids = {mario:"snes/"+mario.arquivo,kirby:"snes/"+kirby.arquivo};
const catalog = [{name:"Snes",games:[{id:0,name:mario.titulo, key:"Snes|Snes\\Mario (USA).sfc",libraryId:ids.mario}]}];
const space = {type:"libraryState",enabled:true,ssd:true,livre:3000000000,total:10000000000,local:[],baixados:[]};
const server = rules=>({eu:"xbox",aparelhos:[{id:"xbox",regras:rules},{id:"switch",regras:{}},{id:"celular",regras:{}}],
  consoles:[{id:"snes",nome:"Super Nintendo"}],lixeira:[],erros:[]});
const sent = (page,type) => page.evaluate(type=>messages.filter(m=>m.type===type),type);

async function open(t, state=space) {
  const app = await start(browser,t,catalog);
  await app.press("a");
  if (state) await app.send(state);
  const sync = async (rules={}, jogos=[mario,kirby]) => {
    await app.page.waitForFunction(()=>librarySyncRequest?.id);
    const request = await app.page.evaluate(()=>librarySyncRequest.id);
    await app.send({type:"librarySyncResult",request,...(jogos ? {answer:server(rules),jogos} : {error:"Biblioteca sem conexão. As mudanças ficam guardadas neste Xbox."})});
  };
  return {...app,sync};
}

const focused = page => page.locator("#plus .focused strong").textContent();
async function openSettings(app) {
  await app.press("menu","down","down","down","down");
  assert.equal(await focused(app.page),"Jogos dos aparelhos");
  await app.press("a","a");
}

test("Ajustes escondem a biblioteca sem configuração e para os outros perfis",async t=>{
  const app = await open(t,null);
  await app.press("menu");
  assert.equal(await app.page.getByText("Jogos dos aparelhos",{exact:true}).count(),0);
  await app.press("b");
  await app.send(space);
  await app.page.evaluate(()=>switchProfile(profiles[1]));
  await app.press("menu");
  assert.equal(await app.page.getByText("Jogos dos aparelhos",{exact:true}).count(),0);
  assert.equal((await sent(app.page,"libraryProfile")).at(-1).enabled,false);
});

test("nenhuma regra inicial baixa jogos e Manter tudo mostra tamanho antes de ligar",async t=>{
  const app = await open(t);
  await app.sync();
  assert.deepEqual(await sent(app.page,"libraryDownload"),[]);
  await openSettings(app);
  assert.equal(await focused(app.page),"Manter tudo");
  await app.press("a");
  assert.match(await app.page.locator("#plus").innerText(),/4 GB para baixar/);
  assert.match(await app.page.locator("#plus").innerText(),/3 GB livres/);
  assert.deepEqual(await sent(app.page,"libraryDownload"),[]);
  await app.press("a");
  assert.deepEqual((await sent(app.page,"libraryDownload")).map(m=>m.id),[ids.mario]);
});

test("a regra offline fica salva e é reenviada antes de baixar",async t=>{
  const app = await open(t);
  await app.sync({},null);
  await openSettings(app);
  await app.press("down","a");
  assert.match(await app.page.locator("#plus").innerText(),/Biblioteca sem conexão/);
  await app.page.waitForFunction(()=>messages.filter(m=>m.type==="librarySync").length===2);
  const change = JSON.parse((await sent(app.page,"librarySync")).at(-1).body).mudancas[0];
  await app.sync({},null);
  assert.equal(change.regra,"favoritos");
  assert.equal(change.valor,true);
  assert.equal(await app.page.evaluate(()=>libraryPending().xbox.favoritos.at),change.at);
  assert.deepEqual(await sent(app.page,"libraryDownload"),[]);
  await app.page.evaluate(()=>syncLibrary());
  await app.sync({favoritos:{at:change.at,valor:true}});
  assert.deepEqual(await app.page.evaluate(()=>libraryPending().xbox),{});
});

test("a mudança mais recente vence mesmo quando a resposta chega fora de ordem",async t=>{
  const app = await open(t);
  await app.page.evaluate(()=>changeLibraryRule("xbox","console:snes",true));
  const at = await app.page.evaluate(()=>libraryPending().xbox["console:snes"].at);
  await app.sync({"console:snes":{at:at-1,valor:false}});
  assert.equal(await app.page.evaluate(()=>libraryRules("xbox")["console:snes"].valor),true);
  await app.page.evaluate(()=>syncLibrary());
  await app.sync({"console:snes":{at:at+1,valor:false}});
  assert.equal(await app.page.evaluate(()=>libraryRules("xbox")["console:snes"].valor),false);
  assert.deepEqual(await app.page.evaluate(()=>libraryPending().xbox),{});
});

test("resolução por jogo ganha dos grupos e escolhe uma edição com todos os discos",async t=>{
  const {page} = await open(t);
  const selected = await page.evaluate(()=>{
    const list=[
      {console:"psx",arquivo:"Nave (USA).chd",franchises:["Nave"]},
      {console:"psx",arquivo:"Nave (USA).m3u",discos:4,franchises:["Nave"]},
      {console:"psx",arquivo:"Nave (Europe).cue",franchises:["Nave"]},
      {console:"snes",arquivo:"Corrida.sfc"}
    ];
    const rules={"franquia:Nave":{valor:true,at:1},"jogo:psx/Nave (USA).chd":{valor:false,at:2},
      "jogo:snes/Corrida.sfc":{valor:true,at:2}};
    return resolveLibraryGames(list,rules).map(game=>[libraryId(game),game.discos??1]);
  });
  assert.deepEqual(selected,[["snes/Corrida.sfc",1]],"tirar uma versão não traz outra pelo grupo");
  const best = await page.evaluate(()=>resolveLibraryGames([
    {console:"psx",arquivo:"Nave (USA).chd"},{console:"psx",arquivo:"Nave (USA).m3u",discos:4},
    {console:"psx",arquivo:"Nave (Europe).cue"}],{tudo:{valor:true,at:1}}).map(libraryId));
  assert.deepEqual(best,["psx/Nave (USA).m3u"]);
});

test("desligar um grupo para de baixar e não apaga o que já veio",async t=>{
  const app = await open(t,{...space,local:[ids.kirby],baixados:[ids.kirby]});
  await app.sync({"console:snes":{valor:false,at:9},favoritos:{valor:true,at:3}});
  assert.deepEqual(await sent(app.page,"libraryRemove"),[]);
  await app.page.evaluate(()=>syncLibrary());
  await app.sync({["jogo:"+ids.kirby]:{valor:false,at:10}});
  assert.deepEqual((await sent(app.page,"libraryRemove")).map(m=>m.id),[ids.kirby]);
});

test("o jogo pedido passa na frente e um jogo com defeito não segura a fila",async t=>{
  const app = await open(t);
  await app.sync({tudo:{valor:true,at:9},["jogo:"+ids.kirby]:{valor:true,at:5}});
  assert.deepEqual((await sent(app.page,"libraryDownload")).map(m=>m.id),[ids.kirby]);
  await app.send({type:"libraryJob",id:ids.kirby,state:"error",message:"Falta um disco ou faixa na lista do jogo."});
  assert.deepEqual((await sent(app.page,"libraryDownload")).map(m=>m.id),[ids.kirby,ids.mario]);
});

test("fila baixa um por vez, mostra o progresso e informa quanto falta de espaço",async t=>{
  const app = await open(t);
  await app.sync({tudo:{valor:true,at:1}});
  await openSettings(app);
  await app.press("down","down","down","down","a");
  await app.send({type:"libraryJob",id:ids.mario,state:"downloading",done:1000000000,total:2000000000});
  assert.match(await app.page.locator("#plus").innerText(),/1 GB de 2 GB baixados/);
  assert.equal((await sent(app.page,"libraryDownload")).length,1);
  await app.send({type:"libraryJob",id:ids.mario,state:"space",missing:1500000000});
  assert.match(await app.page.locator("#plus").innerText(),/Faltam 1,5 GB/);
  assert.equal((await sent(app.page,"libraryDownload")).length,1);
  await app.send({...space,livre:8000000000});
  await app.sync({tudo:{valor:true,at:1}});
  assert.equal((await sent(app.page,"libraryDownload")).length,2);
  await app.send({...space,local:[ids.mario],baixados:[ids.mario]});
  await app.send({type:"libraryJob",id:ids.mario,state:"done"});
  assert.equal((await sent(app.page,"libraryDownload")).at(-1).id,ids.kirby);
});

test("Tirar daqui avisa sobre o original e pede confirmação para o baixado mesmo sem rede",async t=>{
  const app = await open(t,{...space,local:[ids.mario,ids.kirby],baixados:[ids.kirby]});
  await app.sync({},null);
  await app.page.evaluate(()=>openCard(all[0]));
  await app.press("right","a");
  assert.match(await app.page.locator("#status").innerText(),/Este jogo já estava no SSD. O Bloom não apaga./);
  assert.deepEqual(await sent(app.page,"libraryRemove"),[]);
  await app.press("b");
  await app.page.evaluate(id=>openCard({...all[0],name:"Kirby",libraryId:id,libraryOwned:true}),ids.kirby);
  await app.press("right","a");
  assert.match(await app.page.locator("#plus").innerText(),/continua no servidor e seus saves ficam guardados/);
  assert.deepEqual(await sent(app.page,"libraryRemove"),[]);
  await app.press("down","a");
  assert.deepEqual((await sent(app.page,"libraryRemove")).map(m=>m.id),[ids.kirby]);
  assert.equal(await app.page.evaluate(id=>libraryPending().xbox["jogo:"+id].valor,ids.kirby),false);
});

test("a ficha no painel do Switch registra a regra daquele aparelho",async t=>{
  const app = await open(t);
  await app.sync();
  await app.press("menu","down","down","down","down","a","down","a");
  const tem = (await sent(app.page,"libraryTem")).at(-1);
  assert.equal(tem.aparelho,"switch");
  await app.send({type:"libraryTemResult",request:tem.request,answer:{jogos:[]}});
  await app.press("down","down","a","a","down","a","a");
  assert.equal(await app.page.locator("#plus .details .focused").innerText(),"Baixar");
  await app.press("a");
  assert.equal(await app.page.evaluate(id=>libraryPending().switch["jogo:"+id].valor,ids.mario),true);
  assert.deepEqual(await sent(app.page,"libraryDownload"),[]);
});

test("lista vazia do servidor preserva o jogo que já está no SSD",async t=>{
  const app = await open(t,{...space,local:[ids.kirby],baixados:[ids.kirby]});
  await app.sync({tudo:{at:10,valor:false}},[]);
  assert.deepEqual(await sent(app.page,"libraryRemove"),[]);
  assert.deepEqual(await sent(app.page,"libraryDownload"),[]);
});

test("reler o SSD após baixar conserva a ficha e o jogo selecionado",async t=>{
  const app = await open(t);
  await app.sync();
  await app.page.evaluate(()=>{
    changePage(1);
    selectGame(0);
    openCard(all[0]);
  });
  await app.send({type:"catalog",preserve:true,systems:[{name:"Snes",games:[
    {id:0,name:"Kirby",key:"Snes|Snes\\Kirby.sfc",libraryId:ids.kirby,libraryOwned:true},
    {...catalog[0].games[0],id:1}
  ]}]});
  assert.equal(await app.page.locator("#plus h2").innerText(),"Mario");
  assert.equal(await app.page.evaluate(()=>games()[gameIndex].id),1);
});

test("Adicionar jogos mostra o QR Code que o servidor mandou, e só se for imagem embutida",async t=>{
  const qr = process.env.BLOOM_TEST_QR || "data:image/svg+xml;base64,"+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 0h8v8H0z"/></svg>').toString("base64");
  const app = await open(t);
  const answer = async adicionar=>{
    await app.page.waitForFunction(()=>librarySyncRequest?.id);
    const request = await app.page.evaluate(()=>librarySyncRequest.id);
    await app.send({type:"librarySyncResult",request,answer:{...server({}),adicionar},jogos:[mario]});
  };
  await answer({url:"https://hub.exemplo",qr:"https://fora.exemplo/x.svg"});
  await app.press("menu","down","down","down","down","a");
  assert.equal(await app.page.getByText("Adicionar jogos",{exact:true}).count(),0);
  await app.page.evaluate(()=>scheduleLibrarySync());
  await answer({url:"https://hub.exemplo",qr});
  await app.press("down","down","down");
  assert.equal(await focused(app.page),"Adicionar jogos");
  await app.press("a");
  assert.equal(await app.page.locator("#plus .plus-side img").getAttribute("src"),qr);
  assert.ok(await app.page.locator("#plus .plus-side img").evaluate(img=>img.decode().then(()=>img.naturalWidth>0)));
  if (process.env.BLOOM_TEST_SHOT) await app.page.screenshot({path:process.env.BLOOM_TEST_SHOT});
  await app.press("b");
  assert.equal(await focused(app.page),"Adicionar jogos");
});
