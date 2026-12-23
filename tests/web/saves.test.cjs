"use strict";
const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser, start} = require("./harness.cjs");
let browser;
before(async () => { browser = await openBrowser(); });
after(() => browser.close());

const catalog = () => [
  {name:"Snes", games:[{id:0, key:"Snes|Kirby (USA).sfc", name:"Kirby (USA)", core:"snes9x"}]},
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
