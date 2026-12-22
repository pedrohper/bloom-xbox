const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser, start} = require("./harness.cjs");

let browser;
before(async () => { browser = await openBrowser(); });
after(async () => { await browser?.close(); });
const open = (t, ...options) => start(browser, t, ...options);

const read = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
const view = page => page.locator("#plus").getAttribute("data-view");
const attempt = page => page.evaluate(() => messages.filter(m => m.type === "launch").at(-1).attempt);
async function returnFromGame({page, press, send}) {
  await press("a");
  await page.evaluate(() => launchGame(all[0]));
  const token = await attempt(page);
  await send({type:"launched", id:0, attempt:token});
  await send({type:"active", active:false});
  await send({type:"active", active:true});
  assert.equal(await view(page), "outcome");
  return token;
}
async function restart({page, send}, systems) {
  await page.reload();
  await send({type:"catalog", systems, message:""});
}
const systems = [{name:"SNES", games:[{id:0, key:"s|a", name:"Teste (USA)"}]}];

test("an unanswered result question comes back after Bloom restarts", async t => {
  const app = await open(t, systems);
  const token = await returnFromGame(app);
  await restart(app, systems);
  assert.equal(await view(app.page), "welcome");
  await app.press("a");
  assert.equal(await view(app.page), "outcome");
  await app.press("a");
  assert.deepEqual((await read(app.page, "sessions")).map(s => s.attempt), [token]);
  await restart(app, systems);
  await app.press("a");
  assert.equal(await app.page.locator("#plus").isVisible(), false);
  assert.equal((await read(app.page, "sessions")).length, 1);
});

test("leaving the question without an answer discards it", async t => {
  const app = await open(t, systems);
  await returnFromGame(app);
  await app.press("b");
  await restart(app, systems);
  await app.press("a");
  assert.equal(await app.page.locator("#plus").isVisible(), false);
  assert.equal(await read(app.page, "sessions"), null);
});

test("rereading the SSD keeps the open question", async t => {
  const app = await open(t, systems);
  await returnFromGame(app);
  await app.send({type:"catalog", systems, message:""});
  assert.equal(await view(app.page), "outcome");
});

test("another player never receives a pending question", async t => {
  const app = await open(t, systems);
  await returnFromGame(app);
  await restart(app, systems);
  await app.press("right", "a");
  assert.equal(await app.page.locator("#plus").isVisible(), false);
  assert.equal(await read(app.page, "Ronaldo:sessions"), null);
});

const save = (device, date) => ({name:"s|Teste", device, date});
async function historyOf(t, saves) {
  const {page, send} = await open(t, []);
  await send({type:"catalog", systems:[{name:"SNES", games:[{id:0, key:"s|rom/Teste.zip", name:"Teste"}]}],
    message:"", extras:JSON.stringify({version:1, asOf:"2026-01-03", saves, tips:{}, tags:{}})});
  return page.evaluate(() => saved[0].history.map(v => [v.device, v.date]));
}
test("saves from two devices at the same time both appear", async t => {
  assert.equal((await historyOf(t, [save("xbox","2026-01-02"), save("switch","2026-01-02")])).length, 2);
});
test("the newest save comes first whatever the index order", async t => {
  assert.deepEqual(await historyOf(t, [save("xbox","2026-01-01"), save("switch","2026-01-02")]),
    [["switch","2026-01-02"], ["xbox","2026-01-01"]]);
});

test("a failed launch stays on screen and can be retried", async t => {
  const {page, press, send, launches} = await open(t, systems);
  await press("a");
  await page.evaluate(() => launchGame(all[0]));
  await send({type:"launchFailed", id:0, attempt:await attempt(page), message:"Emulador indisponível"});
  assert.equal(await view(page), "failed");
  assert.match(await page.locator("#plus").innerText(), /Emulador indisponível/);
  await press("a");
  assert.deepEqual(await launches(), [0, 0]);
  await send({type:"launchFailed", id:0, attempt:await attempt(page), message:"De novo"});
  await press("down", "a");
  assert.equal(await view(page), "report");
  await press("b", "b");
  assert.equal(await page.locator("#plus").isVisible(), false);
});

for (const [name, open_] of [["card", "openCard(all[0])"], ["search", "quickSearch()"], ["settings", "showPanel('center')"]])
  test(`a status message never covers the ${name} buttons`, async t => {
    const {page, press} = await open(t, systems);
    await press("a");
    await page.evaluate(open_);
    await page.evaluate(() => notify("Pedro · Saves compartilhados neste Xbox", true));
    const overlap = await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector("#plus > p"));
      const a = document.querySelector("#status").getBoundingClientRect(), b = range.getBoundingClientRect();
      return a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;
    });
    assert.equal(overlap, false);
  });

test("the empty home shows its focus with the Bloom ring", async t => {
  const {page, press} = await open(t, []);
  await press("a");
  assert.equal(await page.evaluate(() => document.activeElement.id), "empty");
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector("#empty")).outlineStyle), "auto");
});

const partyExtras = JSON.stringify({version:1, party:{url:"http://example.invalid"}, tags:{"s|Teste":[2]}, tips:{}, saves:[]});
const partyGames = [{name:"SNES", games:[{id:0, key:"s|rom/Teste.zip", name:"Teste (USA)"}]}];
async function partyCard(t) {
  const app = await open(t, []);
  await app.send({type:"catalog", systems:partyGames, message:"", extras:partyExtras});
  await app.press("right", "right", "right", "a");
  assert.equal(await view(app.page), "party");
  await app.page.evaluate(() => openCard(all[0]));
  return app;
}
test("a party game opens only after accepting the shared saves", async t => {
  const {page, press, launches} = await partyCard(t);
  await press("a");
  assert.deepEqual(await launches(), []);
  assert.equal(await view(page), "sharedSaves");
  assert.match(await page.locator("#plus").innerText(), /progresso.*Pedro.*Ronaldo.*Gustavo/is);
  assert.match(await page.evaluate(() => document.activeElement.textContent), /Voltar/);
  await press("a");
  assert.equal(await view(page), "card");
  await press("a", "down", "a");
  assert.deepEqual(await launches(), [0]);
});
test("a party launch never enters a personal history", async t => {
  const {page, press, send} = await partyCard(t);
  await press("a", "down", "a");
  await send({type:"launched", id:0, attempt:await attempt(page)});
  await send({type:"active", active:false});
  await send({type:"active", active:true});
  await press("a");
  for (const key of ["sessions", "records", "recent", "Festa:sessions", "Festa:records"])
    assert.equal(await read(page, key), null, key);
});

test("the home shows who is playing", async t => {
  const {page, press} = await open(t, systems);
  await press("right", "a");
  assert.equal(await page.locator("#player-name").innerText(), "Ronaldo");
  assert.equal(await page.locator("#player-name").isVisible(), true);
});
