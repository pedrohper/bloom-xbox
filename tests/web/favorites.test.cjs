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
  const [{progress, ...first}] = await sent(page);
  assert.deepEqual(first, {profile:"Pedro", changes:[], avatars:{}});
  assert.match(progress.device, /^xbox-[a-z0-9-]{18}$/);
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
test("time, stage and rating travel both ways and the newest mark wins", async t => {
  const {page, send} = await open(t);
  const reply = progress => send({type:"favoritesState", answer:{favorites:[], unknown:[], progress}});
  await reply({unknown:[], games:[]});
  await page.evaluate(() => {
    const kirby = findGame(g => g.id === 2);
    sessions = [{key:kirby.key, start:1, duration:600000}, {key:kirby.key, start:2, duration:60000}];
    openCard(kirby);
    updateRecord(kirby, {stage:"Jogando"});
    clearTimeout(favoritesTimer); sendFavorites();
  });
  const {played, marks:[mark]} = (await sent(page)).at(-1).progress;
  assert.deepEqual(played, {[KIRBY]:660});
  assert.equal(mark.game, KIRBY);
  assert.equal(mark.stage.value, "Jogando");
  // A nota dada aqui enquanto a resposta vinha não se perde.
  await page.evaluate(() => { updateRecord(findGame(g => g.id === 2), {rating:5}); clearTimeout(favoritesTimer); });
  await reply({unknown:[], games:[
    {id:"hub2", files:[KIRBY], others:3600, achievements:{won:3, total:10}, stage:{value:"Zerado", at:mark.stage.at + 1}, rating:{value:2, at:1}},
    {id:"hub1", files:RACE, others:0, stage:{value:"Quero jogar", at:5}},
    {id:"xbox-fora", files:[], others:9}]});
  const now = () => page.evaluate(() => [2,0].map(id => { const g = findGame(g => g.id === id), {stage, rating} = entryFor(g); return [stage, rating ?? null, playedMs(g)]; }));
  assert.deepEqual(await now(), [["Zerado", 5, 4260000], ["Quero jogar", null, 0]]);
  assert.match(await page.locator("#plus").innerText(), /Tempo de jogo\s*1 ?h 11 min[^]*Conquistas\s*3 de 10/);
  await page.evaluate(() => sendFavorites());
  const next = (await sent(page)).at(-1).progress;
  assert.deepEqual([next.played, next.marks.map(m => [m.game, m.rating.value, "stage" in m])], [{}, [[KIRBY, 5, false]]]);
});
test("marks made before the sync go out once with the oldest date", async t => {
  const {page} = await start(browser, t, catalog, {extras});
  await page.evaluate(() => localStorage.setItem("records", JSON.stringify({"Snes|Kirby (USA).sfc":{stage:"Zerado", rating:4}, "Snes|F-Zero (USA).sfc":{stage:"Sem marca", rating:0}})));
  await page.evaluate(() => { records = readValue(scoped("records"), {}); });
  assert.deepEqual(await page.evaluate(() => progressToSend().marks), [{game:KIRBY, stage:{value:"Zerado", at:1}, rating:{value:4, at:1}}]);
});
test("a game suggested on the phone shows up once, only over the home screen", async t => {
  const {page, press, send} = await open(t);
  const reply = suggestion => send({type:"favoritesState", answer:{favorites:[], unknown:[], suggestion}});
  const kirby = at => ({id:"hub2", files:[KIRBY], profile:"Ronaldo", device:"android-1", at});
  const kind = () => page.evaluate(() => trail.at(-1)?.kind);
  await page.evaluate(() => openCard(findGame(g => g.id === 0)));
  await reply(kirby(100));
  assert.equal(await kind(), "card");
  await press("b");
  await page.evaluate(() => sendFavorites());
  await reply(kirby(100));
  assert.match(await page.locator("#plus").innerText(), /Ronaldo sugeriu[^]*Kirby[^]*Ver o jogo/);
  await press("a");
  assert.equal(await kind(), "card");
  await press("b");
  await page.evaluate(() => sendFavorites());
  await reply(kirby(100));
  assert.equal(await kind(), undefined);
});
