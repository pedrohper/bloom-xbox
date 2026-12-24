"use strict";
const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser, start} = require("./harness.cjs");
let browser;
before(async () => { browser = await openBrowser(); });
after(() => browser.close());

const catalog = () => [
  {name:"Snes", games:[{id:0, key:"Snes|roms/Kirby (USA).sfc", name:"Kirby (USA)", core:"snes9x"}]},
  {name:"ps2", games:[{id:1, key:"ps2|Okami (USA).iso", name:"Okami (USA)", core:"xbsx2"}]}
];
const extras = JSON.stringify({party:{url:"http://192.168.0.2:8197/"}});

async function open(t, player, guestSaves) {
  const app = await start(browser, t, catalog(), {extras});
  await app.send({type:"catalog", systems:catalog(), extras, guestSaves, message:""});
  await app.page.evaluate(name => { playerChosen = true; profile = name; refreshProfile(); closePanel(); }, player);
  const launch = async id => {
    await app.page.evaluate(id => { pendingLaunch = null; messages.length = 0; launchGame(all.find(g => g.id === id)); }, id);
    return app.page.evaluate(() => messages.filter(m => m.type === "launch").map(m => m.player));
  };
  const panel = () => app.page.evaluate(() => document.querySelector("#plus").hidden ? null : document.querySelector("#plus").dataset.view);
  return {...app, launch, panel};
}

test("each guest opens the game with a folder of their own and Pedro keeps the default one", async t => {
  const ronaldo = await open(t, "Ronaldo", true);
  assert.deepEqual(await ronaldo.launch(0), ["Ronaldo"]);
  assert.match(await ronaldo.page.locator("#status").innerText(), /Saves de Ronaldo/);
  const pedro = await open(t, "Pedro", true);
  assert.deepEqual(await pedro.launch(0), [""]);
  assert.match(await pedro.page.locator("#status").innerText(), /Saves de Pedro/);
});

test("PlayStation 2 stays shared and says so", async t => {
  const {launch, page} = await open(t, "Ronaldo", true);
  assert.deepEqual(await launch(1), [""]);
  assert.match(await page.locator("#status").innerText(), /Saves compartilhados/);
});

test("Festa plays without the shared-saves question only where the saves are separate", async t => {
  const {launch, panel} = await open(t, "Festa", true);
  assert.deepEqual(await launch(0), ["Festa"]);
  assert.deepEqual(await launch(1), []);
  assert.equal(await panel(), "sharedSaves");
});

test("without the folders on the SSD nothing changes", async t => {
  const guest = await open(t, "Ronaldo", false);
  assert.deepEqual(await guest.launch(0), [""]);
  assert.match(await guest.page.locator("#status").innerText(), /Saves compartilhados/);
  const party = await open(t, "Festa", false);
  assert.deepEqual(await party.launch(0), []);
  assert.equal(await party.panel(), "sharedSaves");
});

test("a guest is not shown the saves of Pedro as if they were theirs", async t => {
  const {page} = await open(t, "Gustavo", true);
  await page.evaluate(() => openSaves());
  assert.equal(await page.locator("#saves").isVisible(), false);
  assert.match(await page.locator("#status").innerText(), /saves de Gustavo ficam só no SSD/);
});

const withSaves = JSON.stringify({asOf:"2026-12-24T10:00:00", saves:[
  {name:"Snes|Kirby (USA)", date:"2026-12-20T08:00:00", device:"switch"},
  {name:"Snes|Kirby (USA)", date:"2026-12-23T21:30:00", device:"xbox"}
]});
const card = page => page.evaluate(() => openCard(all[0]));
const facts = page => page.locator("#plus .facts").innerText();

test("the card tells when and where the last save was made, and Back returns to it", async t => {
  const {page, press, send} = await open(t, "Pedro", true);
  await card(page);
  assert.doesNotMatch(await facts(page), /Último save/);
  await send({type:"catalog", systems:catalog(), extras:withSaves, guestSaves:true, message:""});
  await card(page);
  assert.match(await facts(page), /Último save\s*23\/12, 21:30 · Xbox/);
  await page.evaluate(() => trail.at(-1).actions.find(a => a.name === "Ver saves").action());
  assert.match(await page.locator("#saved-count").innerText(), /1 jogo\s+·\s+Conferidos em 24\/12, 10:00/);
  await press("b");
  assert.deepEqual(await page.evaluate(() => [saves.hidden, document.querySelector("#plus").hidden]), [true, false]);
  assert.match(await page.locator("#plus h2").innerText(), /Kirby/);
  // Pela barra, Voltar continua indo ao Início.
  await press("b");
  await page.evaluate(() => { shortcut = 0; dockInput("a"); });
  await press("b");
  assert.deepEqual(await page.evaluate(() => [saves.hidden, document.querySelector("#plus").hidden]), [true, true]);
});

test("a guest with a folder of their own does not see the date of Pedro", async t => {
  const {page, send} = await open(t, "Ronaldo", true);
  await send({type:"catalog", systems:catalog(), extras:withSaves, guestSaves:true, message:""});
  await card(page);
  assert.doesNotMatch(await facts(page), /Último save/);
  assert.equal(await page.evaluate(() => trail.at(-1).actions.some(a => a.name === "Ver saves")), false);
});
