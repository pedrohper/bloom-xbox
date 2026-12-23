const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

// Run the packaged script with a minimal host, without a WebView2 dependency.
const stub = new Proxy(function () {}, {
  get(_, key) { if (key === Symbol.toPrimitive) return () => ""; return key === Symbol.iterator ? function* () { yield* Array(6).fill(stub); } : stub; },
  apply() { return stub; }
});
const context = vm.createContext({
  document: stub, window: {chrome: {webview: stub}, addEventListener: stub},
  matchMedia: stub, setInterval: stub, localStorage: stub
});
for (const file of ["pad.js","genres.js","memories.js","plus.js","score.js","launch.js","app.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../../src/RetroHub.Xbox/Web",file), "utf8"), context);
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
test("Doctor keeps reports separate from successful emulator dispatch",()=>{
 const prev={stage:"Jogando",issue:"Tela preta"};
 const result=context.doctorRecord(prev,"missing",100);
 assert.equal(result.failure,"missing");
 assert.equal(result.stage,"Jogando");
 assert.equal(context.doctorRecord(result,null,101).issue,"Tela preta");
 assert.equal(context.doctorRecord(result,null,101).failure,null);
 assert.equal(prev.failure,undefined);
});
test("recommendations avoid finished games, failures and duplicate editions",()=>{
 const lib=["A","B","C","D","E","F"].map(key=>({key,name:key==="F"?"E":key,tags:[2,"Corrida"],system:"SNES"}));
 const list=context.suggest(lib,{A:{rating:5,launches:2},B:{stage:"Zerado"},C:{failure:"missing"},D:{issue:"Controle"}},[]);
 assert.deepEqual(Array.from(list,g=>g.key),["E"]);
});
test("local medals count distinct played games and marked finishes",()=>{
 const badges=context.medals({a:{launches:40},b:{stage:"Zerado"},c:{confirmed:2},d:{confirmed:1}});
 assert.deepEqual(Array.from(badges.slice(0,2),b=>b.count),[2,1]);
});
test("dynamic backdrop is stable for each game and respects the palette",()=>{
 assert.equal(context.tintFor("Mario"),context.tintFor("Mario"));
 assert.notEqual(context.tintFor("Mario"),context.tintFor("Zelda"));
 assert.match(context.tintFor(""),/^tone[0-5]$/);
});
test("panel cues follow actual transitions and ignore blocked input",()=>{
 const cues=[];
 const send=key=>vm.runInContext('panelInput("'+key+'")',ctx);
 const ctx=vm.createContext({document:stub,window:{chrome:{webview:stub},addEventListener:stub},setInterval:stub,localStorage:stub,matchMedia:stub,record:n=>cues.push(n)});
 for(const f of ["pad.js","genres.js","memories.js","plus.js","score.js","launch.js","app.js"])vm.runInContext(fs.readFileSync(path.join(__dirname,"../../src/RetroHub.Xbox/Web",f),"utf8"),ctx);
 vm.runInContext('sound=record;renderPanel=()=>{};trail=[{kind:"personal",index:0,width:1,size:6,actions:[{action:()=>{}},{action:()=>showPanel("album",[])}]}]',ctx);
 send("up");send("x");send("a");send("down");send("down");send("a");
 assert.deepEqual(cues,["move","album"]);
});

test("startup requires a player and keeps the cursor on the four profiles", () => {
  vm.runInContext(`trail=[{kind:"welcome",actions:[{},{},{},{}],width:4,index:0}]`,context);
  for (const key of ["b","menu","rt","down"]) context.panelInput(key);
  assert.equal(vm.runInContext("trail[0].index",context),0);
  assert.equal(gridMove(3,4,4,"right"),3);
  assert.equal(gridMove(2,4,4,"left"),1);
  vm.runInContext("trail=[]",context);
});

test("Xbox shake guide is restricted to the Wii Galaxy games", () => {
  for (const name of ["Super Mario Galaxy","Super Mario Galaxy 2"]) {
    const lines=context.galaxyControls({name,system:"Nintendo Wii"});
    assert.ok(lines.some(line=>line.includes("X ou RB")));
    assert.ok(lines.some(line=>line.includes("ponteiro")));
  }
  assert.equal(context.galaxyControls({name:"Super Mario Galaxy",system:"Switch"}),null);
  assert.equal(context.galaxyControls({name:"Super Mario Galaxy 3",system:"Wii"}),null);
});

test("USB art matches stable ROM keys and rejects unsafe ids", () => {
  const game={id:7,key:"Wii|A",cover:true};
  for(const bad of [0,-1,"../7","7",1.5,100000]) {
    context.assignSquare(game,{"Wii|A":bad});
    assert.match(context.coverUrl(game),/^\/cover\/7\?/);
  }
  context.assignSquare(game,{"Wii|A":4});
  assert.match(context.coverUrl(game),/^\/square\/4\?/);
  assert.match(context.coverUrl(game,true),/^\/cover\/7\?/);
  context.assignSquare(game,{"Snes|A":4});
  assert.match(context.coverUrl(game),/^\/cover\/7\?/);
});
test("quick search respects the current list until expanded",()=>{
  vm.runInContext('all=[{search:"mario"},{search:"mario kart"},{search:"contra"}]',context);
  const filter=vm.runInContext('({scope:all.slice(1),query:"Mario"})',context);
  assert.equal(context.filteredGames(filter).length,1);
  delete filter.scope;
  assert.equal(context.filteredGames(filter).length,2);
});

test("Festa uses the dock symbol with and without the USB pack",()=>{
  const html=fs.readFileSync(path.join(__dirname,"../../src/RetroHub.Xbox/Web/index.html"),"utf8");
  for(const value of [false,true]){
    vm.runInContext("hasPack="+value,context);
    const url=context.icon(context.profileAvatar("Festa"));
    assert.equal(url,"/party.svg");
    assert.ok(html.includes('aria-label="Festa"><img src="'+url+'"'));
    assert.notEqual(context.icon(context.profileAvatar("Pedro")),url);
  }
});

const plain = value => JSON.parse(JSON.stringify(value));

test("avatar rows follow franchises, keep singles together and memes last", () => {
  const list = context.readAvatarList(JSON.stringify({avatars: [
    {id: 1, franchise: "Super Mario"}, {id: 38, franchise: "Memes"}, {id: 2, franchise: "Super Mario"},
    {id: 5, franchise: "Crash"}, {id: 0, franchise: "Crash"}, {id: "../7", franchise: "Crash"}, {id: 1000, franchise: "Crash"}
  ]}));
  assert.deepEqual(plain(context.avatarRows(list)),
    [{name: "Super Mario", ids: [1, 2]}, {name: "Outros", ids: [0, 5]}, {name: "Memes", ids: [38]}]);
});

test("recent avatars lead the rows, only with icons the pack still has", () => {
  const list = [{id: 1, franchise: "Super Mario"}, {id: 2, franchise: "Super Mario"}];
  assert.deepEqual(plain(context.avatarRows(list, [2, 77, 0, 2, 1])[0]), {name: "Recentes", ids: [2, 1]});
  for (const recent of [[], [77], null, "x"]) assert.equal(context.avatarRows(list, recent)[0].name, "Super Mario");
});

test("the recent list is newest first, unique and short", () => {
  assert.deepEqual(plain(context.recentAvatars([1, 2, 3], 2)), [2, 1, 3]);
  assert.deepEqual(plain(context.recentAvatars([1, 2, 3, 4, 5, 6, 7, 8], 9)), [9, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(plain(context.recentAvatars("broken", 4)), [4]);
});

test("avatar rows wrap vertically, stop at the sides and remember each column", () => {
  const lengths = [3, 12, 1, 5, 2, 4, 2];
  let at = {row: 1, columns: [0, 0, 0, 0, 0, 0, 0]};
  const press = keys => { for (const key of keys.split(" ")) at = context.avatarStep(lengths, at.row, at.columns, key); return at; };
  assert.equal(press("left").columns[1], 0);
  assert.equal(press("right right right").columns[1], 3);
  assert.deepEqual([press("down").row, at.columns[2], press("right").columns[2]], [2, 0, 0]);
  assert.deepEqual([press("up").row, at.columns[1]], [1, 3]);
  assert.equal(press("up up").row, 6);
  assert.equal(press("down").row, 0);
  assert.equal(press("rb").row, 4);
  assert.equal(press("rb").row, 6);
  assert.equal(press("lb").row, 2);
  assert.equal(press("lb").row, 0);
});

test("older avatar packs still get rows, without the repeated Pac-Man", () => {
  for (const index of [undefined, "", "{", '{"avatars":[]}']) {
    const ids = context.avatarRows(context.readAvatarList(index)).flatMap(row => row.ids);
    assert.equal(ids.length, 32);
    assert.equal(new Set(ids).size, 32);
    assert.ok(!ids.includes(31));
  }
});

test("mods leave the library and stay reachable from the original, the category and a search", () => {
  const run = code => vm.runInContext(code, context);
  run(`systems = [{name:"NES", games:[
    {id:0,key:"NES|NES\\\\Mario.zip",name:"Mario",base:""},
    {id:1,key:"NES|Mods\\\\NES\\\\Dupla.nes",name:"Dupla",base:"NES|nes\\\\mario.zip",kind:"Coop e multiplayer"},
    {id:2,key:"NES|Mods\\\\NES\\\\Fases.nes",name:"Fases",base:"NES|NES\\\\Mario.zip",kind:"Jogo novo"},
    {id:3,key:"NES|Mods\\\\NES\\\\Perdido.nes",name:"Perdido",base:"NES|NES\\\\Ausente.zip",kind:"Jogo novo"}]}];
    separateMods(); setupExtras("{}", "{}");`);
  assert.deepEqual(plain(run("[all, systems[0].games, all[0].mods].map(list => list.map(g => g.name))")),
    [["Mario"], ["Mario"], ["Dupla", "Fases"]]);
  assert.deepEqual(plain(run("groups.at(-1).items.map(item => item.name)")), ["Coop e multiplayer", "Jogo novo"]);
  assert.deepEqual(plain(run('[filteredGames({query:""}), filteredGames({query:"mario"}), filteredGames({query:"dupla"})].map(list => list.map(g => g.name))')),
    [["Mario"], ["Mario", "Dupla", "Fases"], ["Dupla"]]);
  assert.equal(run("gameByKey(mods[0].key).original.name"), "Mario");
  assert.equal(run("mods[0].tags[0]"), 2);
});
