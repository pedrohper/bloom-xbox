const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = path.join(__dirname, "../../src/RetroHub.Xbox/Web/memories.js");
const memories = vm.runInNewContext(fs.readFileSync(file, "utf8") + ";memories");
const plain = value => JSON.parse(JSON.stringify(value));
const at = (y, m, d, h = 12) => new Date(y, m, d, h).getTime();
const play = (key, start, minutes) => ({key, start, ...(minutes && {duration: minutes * 60000})});

test("a month places each session on its local day and keeps the weekday offset", () => {
  // December 2026 starts on a Tuesday and has 31 days.
  const month = plain(memories.month([
    play("a", at(2026, 11, 1, 0), 10), play("b", at(2026, 11, 1, 23), 5),
    play("a", at(2026, 11, 31, 23)), play("a", at(2026, 10, 30, 23), 90), play("a", at(2027, 0, 1, 0), 90)
  ], 2026, 11));
  assert.equal(month.lead, 2);
  assert.equal(month.days.length, 31);
  assert.deepEqual(month.days[0].list.map(s => s.key), ["a", "b"]);
  assert.equal(month.days[0].duration, 15 * 60000);
  assert.equal(month.days[30].list.length, 1);
  assert.deepEqual([month.total, month.distinct, month.played, month.duration], [3, 2, 2, 15 * 60000]);
  assert.equal(month.top, "a");
});

test("an empty or leap month stays valid", () => {
  assert.equal(memories.month([], 2028, 1).days.length, 29);
  assert.equal(memories.month([], 2028, 1).top, null);
  assert.deepEqual(plain(memories.bests([])), {longest: null, busiest: null, streak: 0, days: 0});
});

test("records find the longest session, the busiest day and consecutive days", () => {
  const best = plain(memories.bests([
    play("x", at(2026, 1, 27), 20), play("x", at(2026, 1, 28), 45), play("y", at(2026, 2, 1), 30),
    play("y", at(2026, 2, 1, 20), 30), play("z", at(2026, 5, 10), 50)
  ]));
  assert.equal(best.longest.key, "z");
  assert.equal(best.busiest.day, at(2026, 2, 1, 0));
  assert.equal(best.busiest.duration, 60 * 60000);
  assert.equal(best.streak, 3);
  assert.equal(best.days, 4);
});

test("a daylight saving change does not break a streak", () => {
  const before = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    const scoped = vm.runInNewContext(fs.readFileSync(file, "utf8") + ";memories");
    const best = scoped.bests([7, 8, 9].map(d => play("a", new Date(2026, 2, d, 0, 30).getTime())));
    assert.equal(best.streak, 3);
  } finally {
    if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
  }
});

test("damaged entries and repeated attempts are ignored", () => {
  const one = {...play("a", at(2026, 3, 3), 5), attempt: "t1"};
  const list = [one, {...one}, null, {key: "a"}, {key: 3, start: 1}, {key: "a", start: "ontem"},
    {...play("b", at(2026, 3, 3)), duration: -5}];
  const month = memories.month(list, 2026, 3);
  assert.equal(month.total, 2);
  assert.equal(month.duration, 5 * 60000);
});

test("habit medals count days, not repeated sessions", () => {
  const same = [1, 2, 3, 4].map(h => play("a", at(2026, 4, 5, h)));
  assert.deepEqual(plain(memories.badges(same)).map(b => [b.count, b.target]), [[1, 3], [1, 7], [1, 30]]);
});
