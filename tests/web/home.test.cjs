const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser, start} = require("./harness.cjs");

let browser;
before(async () => { browser = await openBrowser(); });
after(async () => { await browser?.close(); });

async function home(t, count) {
  const games = Array.from({length:count}, (_, id) => ({id, key:"s|" + id, name:"Jogo " + id}));
  const app = await start(browser, t, [{name:"SNES", games}]);
  await app.page.evaluate(n => localStorage.setItem("recent", JSON.stringify(Array.from({length:n}, (_, i) => "s|" + i))), count);
  await app.press("a");
  const focused = () => app.page.evaluate(() => document.querySelector("#rail .focused")?.getAttribute("aria-label") ?? null);
  const go = async (...keys) => { await app.press(...keys); return focused(); };
  return {...app, focused, go};
}
const game = n => `Jogo ${n} · SNES`;

test("recent games fill two rows, newest on the left", async t => {
  const {page} = await home(t, 12);
  const at = n => page.evaluate(name => {
    const {left, top} = document.querySelector(`#rail [aria-label="${name}"]`).getBoundingClientRect();
    return [Math.round(left), Math.round(top)];
  }, game(n));
  const [first, below, next] = [await at(0), await at(1), await at(2)];
  assert.ok(Math.abs(below[0] - first[0]) < 8 && below[1] > first[1] + 150);
  assert.ok(next[0] > first[0] + 150 && Math.abs(next[1] - first[1]) < 8);
});

test("the directional pad follows what is on screen", async t => {
  const {page, go} = await home(t, 5);
  assert.equal(await go("down"), game(1));
  assert.equal(await go("right"), game(3));
  assert.equal(await go("right"), game(4), "an incomplete column falls back to its only game");
  assert.equal(await go("right"), game(4));
  assert.equal(await go("left", "left"), game(0));
  assert.equal(await go("left"), game(0));
  assert.equal(await go("down", "down"), null);
  assert.equal(await page.locator("#dock .focused").count(), 1);
  assert.equal(await go("up"), game(1));
  assert.equal(await go("up"), game(0));
  await go("up");
  assert.equal(await page.locator("#plus").getAttribute("data-view"), "profiles");
});

test("a lone game still reaches the dock with one press", async t => {
  const {page, go} = await home(t, 1);
  assert.equal(await go("down"), null);
  assert.equal(await page.locator("#dock .focused").count(), 1);
});

for (const width of [1280, 1920])
  test(`every focused game and its name stay on screen at ${width}`, async t => {
    const {page, press} = await home(t, 20);
    await page.setViewportSize({width, height:width * 9 / 16});
    for (let step = 0; step < 20; step++) {
      const problem = await page.evaluate(() => {
        const box = s => document.querySelector(s).getBoundingClientRect();
        const tile = box("#rail .focused"), name = box("#caption"), dock = box("#dock"), help = box("#home-actions");
        const inside = r => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        const hits = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        if (!inside(tile)) return "tile outside";
        if (!inside(name)) return "name outside";
        if (hits(tile, dock) || hits(name, dock)) return "covers the dock";
        if (hits(help, dock)) return "help over the dock";
        if (Math.abs((name.left + name.right) / 2 - (tile.left + tile.right) / 2) > innerWidth / 4) return "name away from tile";
        return null;
      });
      assert.equal(problem, null, "step " + step);
      await press(step % 2 ? "up" : "down", ...(step % 2 ? ["right"] : []));
    }
  });
