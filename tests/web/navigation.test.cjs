const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

// Run the packaged script with a minimal host, without a WebView2 dependency.
const stub = new Proxy(function () {}, {
  get(_, key) { return key === Symbol.iterator ? function* () { yield* Array(6).fill(stub); } : stub; },
  apply() { return stub; }
});
const context = vm.createContext({
  document: stub, window: {chrome: {webview: stub}, addEventListener: stub},
  matchMedia: stub, setInterval: stub, localStorage: stub
});
for (const file of ["plus.js","app.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../../src/RetroHub.Xbox/Web",file), "utf8"), context);
const {gridMove, displayTitle} = context;

test("platforms stop at row edges and handle a partial last row", () => {
  assert.equal(gridMove(2, 14, 3, "right"), 2);
  assert.equal(gridMove(12, 14, 3, "down"), 12);
  assert.equal(gridMove(11, 14, 3, "down"), 13);
  assert.equal(gridMove(13, 14, 3, "up"), 10);
});
test("second avatar pack reaches its final icon", () => {
  assert.equal(gridMove(11, 15, 6, "down"), 14);
});
test("short titles keep translations and editions", () => {
  assert.equal(displayTitle("Ace Combat Advance (USA, Europe)"), "Ace Combat Advance");
  assert.equal(displayTitle("Mario (Europe) (En,Fr,De)"), "Mario");
  assert.equal(displayTitle("DK (PT-BR)"), "DK (PT-BR)");
  assert.equal(displayTitle("Game (Rev 1)"), "Game (Rev 1)");
});
test("profile isolation preserves the original storage for Pedro", () => {
  for(const name of ["Festa","Ronaldo","Gustavo","Pedro"]) {
    assert.equal(vm.runInContext('profile="'+name+'"; scoped("recent")',context),name==="Pedro"?"recent":name+":recent");
  }
});
test("recap counts distinct games and completed minutes within the year",()=>{
  const s={key:"a",start:new Date(2025,5,1).getTime(),duration:60000};
  const summary=context.yearSummary([s,s,{...s,key:"b",duration:0},{...s,start:0}],2025);
  assert.deepEqual([summary.total,summary.distinct,summary.minutes],[3,2,"2 min"]);
});
