"use strict";
const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser, start} = require("./harness.cjs");
let browser;
before(async () => { browser = await openBrowser(); });
after(() => browser.close());

const game = (id, name) => ({id, key:"Snes|" + name + ".sfc", name, tags:[2,"Corrida",[]]});
const catalog = [{name:"Snes", games:[game(0,"F-Zero (USA)"), game(1,"F-Zero (PT-BR)"), game(2,"Kirby (USA)")]}];
const extras = JSON.stringify({party:{url:"http://192.168.0.2:8197/"}});
const KIRBY = "Super Nintendo|Kirby (USA)", RACE = ["Super Nintendo|F-Zero (USA)","Super Nintendo|F-Zero (PT-BR)"];
const sent = page => page.evaluate(() => messages.filter(m => m.type === "favorites").map(m => JSON.parse(m.body)));
const names = page => page.evaluate(() => favorites.map(g => g.name));
const toggle = (page, id) => page.evaluate(id => toggleFavorite(findGame(g => g.id === id)), id);

async function open(t) {
  const app = await start(browser, t, catalog, {extras});
  await app.press("a");
  await app.page.waitForFunction(() => messages.some(m => m.type === "favorites"));
  return {...app, answer:(favorites, unknown = []) => app.send({type:"favoritesState", answer:{favorites, unknown}})};
}

test("a favorite from another device arrives once, even with two versions here", async t => {
  const {page, answer} = await open(t);
  assert.deepEqual(await sent(page), [{profile:"Pedro", changes:[], avatars:{}}]);
  await answer([{id:"hub1", files:RACE}, {id:"xbox-fora", files:[]}]);
  assert.deepEqual(await names(page), ["F-Zero (USA)"]);
  await answer([]);
  assert.deepEqual(await names(page), ["F-Zero (USA)"], "resposta que ninguém pediu é ignorada");
});
test("a change made while the answer travels is kept and sent next", async t => {
  const {page, answer} = await open(t);
  await toggle(page, 2);
  await answer([]);
  assert.deepEqual(await names(page), ["Kirby (USA)"]);
  await page.waitForFunction(() => messages.filter(m => m.type === "favorites").length === 2);
  const [change] = (await sent(page))[1].changes;
  assert.equal(change.game, KIRBY);
  assert.equal(change.value, true);
  await answer([{id:"hub2", files:[KIRBY]}]);
  assert.deepEqual(await page.evaluate(() => readFavoriteSync().pending), {});
});
test("no answer keeps the change waiting; a game only this drive has stays", async t => {
  const {page, send, answer} = await open(t);
  await answer([]);
  await toggle(page, 2);
  await page.waitForFunction(() => messages.filter(m => m.type === "favorites").length === 2);
  await send({type:"favoritesState", answer:{}});
  assert.deepEqual(await page.evaluate(() => Object.keys(readFavoriteSync().pending)), [KIRBY]);
  await page.evaluate(() => sendFavorites());
  await answer([], [KIRBY]);
  assert.deepEqual(await names(page), ["Kirby (USA)"]);
});
test("removed elsewhere leaves this list too", async t => {
  const {page, answer} = await open(t);
  await answer([{id:"hub2", files:[KIRBY]}]);
  assert.deepEqual(await names(page), ["Kirby (USA)"]);
  await page.evaluate(() => sendFavorites());
  await answer([]);
  assert.deepEqual(await names(page), []);
});
test("the last chosen icon wins on every device, by name", async t => {
  const {page, send} = await start(browser, t, catalog, {extras});
  const avatarIndex = JSON.stringify({avatars:[{id:1,name:"Mario",franchise:"Super Mario"},{id:49,name:"Link",franchise:"Zelda"},{id:54,name:"Goku",franchise:"Dragon Ball"}]});
  await page.evaluate(() => localStorage.setItem("avatar", "49"));
  await send({type:"catalog", systems:catalog, extras, avatars:true, avatarIndex, message:""});
  await send({type:"input", key:"a"});
  await page.waitForFunction(() => messages.some(m => m.type === "favorites"));
  const reply = avatars => send({type:"favoritesState", answer:{favorites:[], unknown:[], avatars}});
  const chosen = () => page.evaluate(() => [avatar, readValue("Gustavo:avatar", 0)]);
  // O que já estava escolhido entra com a data mais antiga possível.
  assert.deepEqual((await sent(page)).at(-1).avatars, {Pedro:{name:"Link", at:1}});
  await reply({Pedro:{name:"Goku", at:50}, Gustavo:{name:"Mario", at:60}, Ronaldo:{name:"Desconhecido", at:70}});
  assert.deepEqual(await chosen(), [54, 1]);
  // A troca feita enquanto a resposta vinha fica como está.
  await page.evaluate(() => { sendFavorites(); localStorage.setItem("avatar", "1"); avatar = 1; noteAvatar("Pedro"); });
  await reply({Pedro:{name:"Goku", at:50}});
  assert.equal((await chosen())[0], 1);
  await page.evaluate(() => { clearTimeout(favoritesTimer); sendFavorites(); });
  const {name, at} = (await sent(page)).at(-1).avatars.Pedro;
  assert.equal(name, "Mario");
  assert.ok(at > 50);
});
