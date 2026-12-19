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
 const badges=context.medals({a:{launches:40},b:{stage:"Zerado"}});
 assert.deepEqual(Array.from(badges.slice(0,2),b=>b.count),[1,1]);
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
 for(const f of ["plus.js","app.js"])vm.runInContext(fs.readFileSync(path.join(__dirname,"../../src/RetroHub.Xbox/Web",f),"utf8"),ctx);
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
