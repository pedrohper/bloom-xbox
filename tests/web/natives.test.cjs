"use strict";
// Jogos comprados do Switch: aparecem na biblioteca e na Festa, mas o Xbox nunca tenta abri-los.
const test = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser, start} = require("./harness.cjs");

let browser;
test.before(async () => { browser = await openBrowser(); });
test.after(() => browser?.close());

const catalog = () => [{name:"Wii", games:[{id:0, key:"Wii|A.rvz", name:"Jogo A"},{id:1, key:"Wii|B.rvz", name:"Jogo B"}]}];
const extras = JSON.stringify({tags:{}, series:["Zelda","Super Mario"]});
const open = t => start(browser, t, catalog(), {natives:true, extras});
const wonder = page => page.evaluate(() => {
  const g = all.find(game => game.native);
  return {id:g.id, system:g.system, tags:g.tags, cover:coverUrl(g), controls:g.controls};
});

test("the purchased game joins the library, its series and the party pool", async t => {
  const {page} = await open(t);
  const game = await wonder(page);
  assert.equal(game.system, "Nintendo Switch");
  assert.ok(game.id < -1000);
  assert.deepEqual(game.tags, [4, "Plataforma", [1]]);
  assert.match(game.cover, /^\/nativo\/010015100b514000\?/);
  assert.match(game.controls, /pula/);
  assert.equal(await page.evaluate(() => all.filter(g => g.tags[0] >= 2).length), 1);
});

test("choosing it explains where to play and never launches", async t => {
  const {page, press, launches} = await open(t);
  await press("a");
  await page.evaluate(() => launchGame(all.find(g => g.native)));
  const panel = () => page.locator("#plus").innerText();
  assert.match(await panel(), /Joga no Switch[\s\S]*Super Mario Bros\. Wonder[\s\S]*Lado Original/);
  await press("a");
  assert.match(await panel(), /rodopio[\s\S]*fantasma/);
  await press("b", "b");
  assert.deepEqual(await launches(), []);
});

test("guests get the same answer instead of the shared saves question", async t => {
  const {page, press, launches} = await open(t);
  await press("right", "right", "right", "a");
  assert.equal(await page.evaluate(() => profile), "Festa");
  await page.evaluate(() => launchGame(all.find(g => g.native)));
  const text = await page.locator("#plus").innerText();
  assert.match(text, /marque quem ganhou/);
  assert.doesNotMatch(text, /saves compartilhados/i);
  assert.deepEqual(await launches(), []);
});

test("a console without the SSD still asks for it", async t => {
  const {page} = await start(browser, t, [], {natives:true});
  assert.equal(await page.evaluate(() => all.length), 0);
});
