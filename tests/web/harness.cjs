"use strict";
// Abre a interface real em um Chrome sem rede, com a ponte nativa simulada.
const assert = require("node:assert/strict");
const path = require("node:path");
const {chromium} = require("playwright-core");

const web = path.resolve(__dirname, "../../src/RetroHub.Xbox/Web");
// Serve only what the native app serves, so a forgotten file fails here and not on the console.
// As sinopses ficam no console, fora do pacote: aqui o app roda sem elas.
const consoleOnly = new Set(["sobre.js"]);
const served = new Set([...require("node:fs").readFileSync(path.join(web,"../MainPage.xaml.cs"),"utf8")
  .matchAll(/path == "\/([\w.-]+\.(?:html|css|js|woff2|svg))"/g)].map(match=>match[1]));
const openBrowser = () => chromium.launch({channel:"chrome"});

async function start(browser, t, catalog, {natives=false, stores=false, guide=false, extras}={}) {
  const page = await browser.newPage({viewport:{width:1280,height:720}, reducedMotion:"reduce"});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route("**/*", route => {
    const file = new URL(route.request().url()).pathname.slice(1);
    return served.has(file)
      ? consoleOnly.has(file) ? route.fulfill({status:404}) : route.fulfill({path:path.join(web, file)}) : route.abort();
  });
  await page.addInitScript(() => {
    window.messages = [];
    const webview = new EventTarget();
    webview.postMessage = message => messages.push(message);
    window.chrome.webview = webview;
    window.receive = data => webview.dispatchEvent(new MessageEvent("message", {data}));
  });
  // Os jogos de Switch só entram nos testes que falam deles.
  if (!guide) await page.addInitScript(()=>localStorage.setItem("guideSeen","true"));
  if (!stores) await page.addInitScript(()=>{window.LOJAS={jogos:[]};});
  if (!natives) await page.addInitScript(() => { window.NATIVOS = []; });
  await page.goto("https://retrohub.invalid/index.html");
  const send = message => page.evaluate(data => receive(data), message);
  const press = async (...keys) => {
    for (const key of keys) await send({type:"input", key});
  };
  const launches = () => page.evaluate(() => messages.filter(m=>m.type==="launch").map(m=>m.id));
  await send({type:"catalog", systems:catalog, extras, message:catalog.length ? "" : "Sem SSD"});
  return {page, press, send, launches};
}

module.exports = {openBrowser, start};
