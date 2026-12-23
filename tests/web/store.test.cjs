const test = require("node:test");
const assert = require("node:assert/strict");
const {openBrowser,start} = require("./harness.cjs");
test("guide resumes and store games never dispatch, including in Festa",async t=>{
  const browser=await openBrowser();
  t.after(()=>browser.close());
  const {page,press,launches}=await start(browser,t,[{name:"Wii",games:[{id:1,key:"Wii|A",name:"A"}]}],{stores:true,guide:true,natives:true});
  await press("a");
  assert.equal(await page.locator("#plus").getAttribute("data-view"),"guide");
  await press("a","down","a","menu","rt","a");
  assert.match(await page.locator("#plus").innerText(),/2 de 6/);
  await press("b","b","b");
  await page.evaluate(()=>{openBrowse();});
  assert.deepEqual(await page.evaluate(()=>groups.slice(0,8).map(g=>g.name)),["Neste aparelho","Biblioteca completa","Favoritos","Plataformas","Gêneros","Franquias","Multiplayer","Na lista"]);
  assert.equal(await page.evaluate(()=>groups[0].games.length),1);
  await page.evaluate(()=>{category=1;pick=all.findIndex(g=>g.storeGame);paintBrowse();});
  assert.ok(await page.locator("#platforms img").count()<=15);
  for(const width of [1280,1920]){
    await page.setViewportSize({width,height:width*9/16});
    assert.ok(await page.locator("#categories").evaluate(n=>n.getBoundingClientRect().bottom<innerHeight*.92));
  }
  await page.evaluate(()=>{showPanel("party");openCard(all.find(g=>g.storeGame&&g.tags[0]>=2&&g.storeGame.gamePass));});
  assert.match(await page.locator("#plus").innerText(),/Game Pass/);
  await press("a");
  assert.match(await page.locator("#plus").innerText(),/modo normal.*reinicia/s);
  assert.deepEqual(await launches(),[]);
});
test("offline store without SSD keeps a readable fallback and blocks launches",async t=>{
  const browser=await openBrowser();
  t.after(()=>browser.close());
  const {page,press,launches}=await start(browser,t,[],{stores:true});
  await press("a");
  await page.evaluate(()=>{openBrowse();});
  await press("a");
  await page.waitForSelector("#grid .focused .art span");
  await press("view");
  assert.match(await page.locator("#plus .pills").innerText(),/Xbox/);
  await press("b");
  await press("a");
  assert.match(await page.locator("#plus").innerText(),/modo normal/);
  assert.deepEqual(await launches(),[]);
});
