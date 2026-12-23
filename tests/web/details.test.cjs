"use strict";
// Ficha do jogo, filtro "Neste aparelho", gêneros e nome curto.
const test = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser, start} = require("./harness.cjs");

let browser;
test.before(async () => { browser = await openBrowser(); });
test.after(() => browser?.close());

const catalog = () => [{name:"Snes", games:[
  {id:0, key:"Snes|roms/Legend of Zelda, The - A Link to the Past (PT-BR).zip", name:"Legend of Zelda, The - A Link to the Past (PT-BR)", genre:"RPG"},
  {id:1, key:"Snes|roms/Teste (USA).zip", name:"Teste (USA)"},
  {id:2, key:"Snes|roms/Teste (Europe).zip", name:"Teste (Europe)"}
]}];
const category = (page, name) => page.evaluate(name => {
  openBrowse(true);
  category = groups.findIndex(group => group.name === name);
  sidebar = false; pick = 0; paintBrowse();
}, name);

test("names drop the region and fix the article unless two games would look the same", async t => {
  const {page, press} = await start(browser, t, catalog());
  await press("a", "a");
  assert.deepEqual(await page.evaluate(() => all.map(shownName)),
    ["The Legend of Zelda: A Link to the Past", "Teste (USA)", "Teste (Europe)"]);
  await page.evaluate(() => openCard(all[0]));
  assert.equal(await page.locator("#plus h2").innerText(), "The Legend of Zelda: A Link to the Past");
});

test("the filter leaves only games on the drive and explains an empty section", async t => {
  const {page, press} = await start(browser, t, catalog(), {natives:true, stores:true});
  await press("a");
  await category(page, "Biblioteca completa");
  const shownGames = () => page.evaluate(() => shown(groups[category]).length);
  assert.ok(await shownGames() > 3);
  await press("x");
  assert.equal(await shownGames(), 3);
  assert.equal(await page.locator("#here-filter").getAttribute("aria-pressed"), "true");
  await category(page, "Na lista");
  assert.match(await page.locator("#platforms").innerText(), /Nada desta seção está neste Xbox/);
  await press("x");
  assert.ok(await shownGames() > 0);
  await category(page, "Neste aparelho");
  assert.equal(await page.locator("#here-filter").isVisible(), false);
});

test("genres replace the old themed shelves and hide the empty ones", async t => {
  const {page, press} = await start(browser, t, catalog());
  await press("a");
  const names = await page.evaluate(() => groups.find(group => group.name === "Gêneros").items.map(item => item.name));
  assert.deepEqual(names, ["RPG", "Outros"]);
  assert.doesNotMatch(await page.evaluate(() => groups.map(group => group.name).join()), /Nave e corrida/);
});

test("the favorite is a star without text, announced and toggled", async t => {
  const {page, press} = await start(browser, t, catalog());
  await press("a");
  await page.evaluate(() => openCard(all[1]));
  await press("down", "down");
  const star = page.locator("#plus .action.toggle");
  assert.equal((await star.innerText()).trim(), "");
  assert.equal(await star.getAttribute("aria-label"), "Favorito");
  assert.equal(await star.getAttribute("aria-pressed"), "false");
  await press("a");
  assert.equal(await star.getAttribute("aria-pressed"), "true");
});

test("a classic shows its open data with the credit and refuses other image origins", async t => {
  const {page, press} = await start(browser, t, catalog());
  await press("a");
  await page.evaluate(() => {
    window.SOBRE = {fotos:{[all[1].system]:"SNES"}, pastas:["Named_Snaps","Named_Titles"],
      jogos:{[all[1].system + "|Teste (USA)"]:["Uma sinopse.",1992,"Estúdio","Teste (USA)","",""]}};
    openCard(all[1]);
  });
  const text = await page.locator("#plus").innerText();
  assert.match(text, /Uma sinopse\.[\s\S]*CC BY-SA 4\.0/);
  assert.match(text, /Fotos/);
  assert.deepEqual(await page.evaluate(() => ["https://example.com/a.png","https://assets.nintendo.com/a.png"].map(safeImage)), [false, true]);
});

test("ports use a separate launch and the same port appears only once across editions", async t => {
  const {page, press, send, launches} = await start(browser,t,catalog());
  const port = {id:"world",name:"World Remastered",app:"SMBRP"};
  await send({type:"catalog",systems:catalog(), improvements:{
    "Snes|Teste (USA)":{port}, "Snes|Teste (Europe)":{port},
    "Snes|Legend of Zelda, The - A Link to the Past (PT-BR)":{visual:"16:9 · Texturas HD"}
  }});
  await press("a");
  await category(page,"Mods");
  assert.deepEqual(await page.evaluate(()=>shown(groups[category]).map(item=>[item.name,item.games.length])),
    [["Ports",1],["Melhorias visuais",1]]);
  await press("a","a");
  assert.match(await page.locator("#plus").innerText(),/saves próprios/);
  await press("a");
  assert.deepEqual(await page.evaluate(()=>messages.filter(m=>m.type==="port")), [{type:"port",port:"world"}]);
  assert.deepEqual(await launches(),[]);
  await press("b","b","right","a","a");
  assert.match(await page.locator("#plus .facts").innerText(),/Texturas HD/);
});
