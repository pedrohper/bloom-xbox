"use strict";

const bridge = window.chrome.webview;
const systemList = document.querySelector("#systems");
const grid = document.querySelector("#grid");
const statusLine = document.querySelector("#status");
const gameName = document.querySelector("#game-name");
const position = document.querySelector("#position");
const diagnostics = document.querySelector("#diagnostics");
const details = document.querySelector("#details");
const columns = 5;
const visibleGames = columns * 2;
const visibleSystems = 9;

let systems = [];
let systemIndex = 0;
let gameIndex = 0;
let area = "games";
let rendered = { system: -1, firstGame: -1, firstSystem: -1, catalog: null };

function post(type, data = {}) {
  bridge.postMessage({ type, ...data });
}

function games() {
  return systems[systemIndex]?.games ?? [];
}

function setSystem(index) {
  if (index < 0 || index >= systems.length || systemIndex === index) return;
  systemIndex = index;
  gameIndex = 0;
  statusLine.textContent = "";
}

function selectGame(id) {
  for (const [index, system] of systems.entries()) {
    const match = system.games.findIndex(game => game.id === id);
    if (match < 0) continue;
    systemIndex = index;
    gameIndex = match;
    area = "games";
    return;
  }
}

function move(key) {

  if (area === "systems") {
    if (key === "up") setSystem(systemIndex - 1);
    if (key === "down") setSystem(systemIndex + 1);
    if ((key === "right" || key === "a") && games().length) area = "games";
    return;
  }

  const last = games().length - 1;
  if (key === "left" && gameIndex % columns === 0) area = "systems";
  else if (key === "left") gameIndex--;
  if (key === "right" && gameIndex % columns < columns - 1 && gameIndex < last) gameIndex++;
  if (key === "up" && gameIndex >= columns) gameIndex -= columns;
  if (key === "down" && Math.floor(gameIndex / columns) < Math.floor(last / columns)) {
    gameIndex = Math.min(gameIndex + columns, last);
  }
}

const home = document.querySelector("#home");
const library = document.querySelector("main");
const rail = document.querySelector("#rail");
const dock = document.querySelector("#dock");
const caption = document.querySelector("#caption");
const tabs = document.querySelectorAll("nav span");
const action = document.querySelector("footer b");
const clock = document.querySelector("time");
function tick() {
  clock.textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
tick();
setInterval(tick, 15000);

let page = 0, cursor = 0, shortcut = -1;
let all = [], recent = [], favorites = [], shelf = [];
function readKeys(name) {
  try {
    const keys = JSON.parse(localStorage.getItem(name));
    if (Array.isArray(keys)) return keys.filter(key => typeof key === "string");
  } catch { /* Storage can be unavailable in WebView. */ }
  return [];
}
function saveKeys(name, list) {
  try { localStorage.setItem(name, JSON.stringify(list.map(game => game.key))); }
  catch { statusLine.textContent = "Não foi possível guardar a lista neste Xbox."; }
}
function resume(id) {
  const last = all.find(g => g.id === id);
  if (last) {
    recent = [last, ...recent.filter(g => g !== last)].slice(0, 20);
    saveKeys("recent", recent);
    selectGame(id);
  }
  changePage(0);
}
function changePage(index) {
  page = index;
  shortcut = -1;
  cursor = 0;
  // Seed the first visit with one title per system, without claiming it was played.
  const picks = systems.map(s => s.games[0]).filter(Boolean);
  shelf = page === 2 ? favorites : [...new Set([...recent, ...picks, ...all.slice(0, 12)])].slice(0, Math.max(12, recent.length));
}
function toggleFavorite(game) {
  if (!game) return;
  if (favorites.includes(game)) favorites.splice(favorites.indexOf(game), 1);
  else favorites.unshift(game);
  saveKeys("favorites", favorites);
  cursor = Math.max(0, Math.min(cursor, shelf.length - 1));
}
function draw() {
  library.hidden = page !== 1;
  home.hidden = page === 1;
  tabs.forEach((tab, i) => tab.classList.toggle("active", i === page));
  Array.from(dock.children).forEach((item, i) => item.classList.toggle("active", shortcut === i));
  action.textContent = shortcut >= 0 || (page === 1 && area === "systems") ? "Abrir" : "Jogar";
  if (page === 1) {
    render();
    gameName.classList.toggle("heart", favorites.includes(games()[gameIndex]));
    return;
  }
  const current = shelf[cursor];
  const cards = [];
  for (let offset = -3; offset <= 3; offset++) {
    const game = shelf[shelf.length >= 7 ? (cursor + offset + shelf.length) % shelf.length : cursor + offset];
    if (!game) continue;
    const tile = makeTile(game);
    tile.dataset.offset = offset;
    tile.classList.toggle("focused", offset === 0 && shortcut < 0);
    cards.push(tile);
  }
  rail.replaceChildren(...cards);
  caption.firstElementChild.textContent = current?.name ?? (page === 2 ? "Sem favoritos ainda" : "Biblioteca vazia");
  caption.firstElementChild.classList.toggle("heart", favorites.includes(current));
  caption.lastElementChild.textContent = current ?
    [current.system, recent.includes(current) ? "Jogar novamente" : "", (cursor + 1) + " / " + shelf.length].filter(Boolean).join("  ·  ") :
    page === 2 ? "Pressione X em um jogo para guardar aqui." : "Conecte o SSD e reabra o bloom.";
}
function handleInput(key) {
  if (!diagnostics.hidden) {
    if (key === "b") post("closeDiagnostics");
    return;
  }
  if (key === "y") return post("last");
  if (key === "lb" || key === "rb") changePage((page + (key === "lb" ? 2 : 1)) % 3);
  else if (shortcut >= 0) {
    if (key === "up" || key === "b") shortcut = -1;
    if (key === "left") shortcut = (shortcut + 3) % 4;
    if (key === "right") shortcut = (shortcut + 1) % 4;
    if (key === "a") {
      if (shortcut === 3) post("diagnostics");
      else changePage(shortcut);
    }
  } else if (page === 1) {
    if (key === "b" && area === "systems") changePage(0);
    else if (key === "x" && area === "games") toggleFavorite(games()[gameIndex]);
    else libraryInput(key);
  } else if (key === "down") shortcut = page;
  else if (key === "b") changePage(0);
  else if (key === "left" && shelf.length) cursor = (cursor + shelf.length - 1) % shelf.length;
  else if (key === "right" && shelf.length) cursor = (cursor + 1) % shelf.length;
  else if (key === "x") toggleFavorite(shelf[cursor]);
  else if (key === "a" && shelf[cursor]) post("launch", { id: shelf[cursor].id });
  draw();
}

function libraryInput(key) {
  if (key === "b") area = "systems";
  else if (key === "y") post("last");
  else if (key === "a" && area === "games") {
    const game = games()[gameIndex];
    if (game) post("launch", { id: game.id });
  } else move(key);
}

function makeTile(game) {
  const tile = document.createElement("article");
  tile.className = "tile";
  const art = document.createElement("div");
  art.className = "art";
  const fallback = document.createElement("span");
  fallback.textContent = game.name;
  if (game.cover) {
    const image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.addEventListener("error", () => art.replaceChildren(fallback), { once: true });
    image.src = "/cover/" + game.id;
    const backdrop = image.cloneNode();
    backdrop.className = "backdrop";
    art.append(backdrop, image);
  } else art.append(fallback);
  const name = document.createElement("div");
  name.className = "tile-name";
  name.textContent = game.name;
  tile.append(art, name);
  return tile;
}

function render() {
  const game = games()[gameIndex];
  if (!game) area = "systems";

  const firstSystem = Math.max(0, Math.min(systemIndex - 4, systems.length - visibleSystems));
  const firstGame = Math.floor(gameIndex / visibleGames) * visibleGames;
  const newCatalog = rendered.catalog !== systems;

  if (newCatalog || rendered.firstSystem !== firstSystem) {
    systemList.replaceChildren(...systems.slice(firstSystem, firstSystem + visibleSystems).map(system => {
      const item = document.createElement("li");
      item.textContent = system.name;
      return item;
    }));
  }
  if (newCatalog || rendered.system !== systemIndex || rendered.firstGame !== firstGame) {
    grid.replaceChildren(...games().slice(firstGame, firstGame + visibleGames).map(makeTile));
  }
  rendered = { system: systemIndex, firstGame, firstSystem, catalog: systems };

  for (const [index, item] of Array.from(systemList.children).entries()) {
    const current = index + firstSystem === systemIndex;
    item.classList.toggle("current", current);
    item.classList.toggle("focused", current && area === "systems");
  }
  for (const [index, tile] of Array.from(grid.children).entries()) {
    const current = index + firstGame === gameIndex;
    tile.classList.toggle("current", current);
    tile.classList.toggle("focused", current && area === "games");
  }

  gameName.textContent = game?.name ?? (systems.length ? "Nenhum jogo neste sistema." : "");
  position.textContent = game ? (gameIndex + 1) + " / " + games().length : "";
}

// The native window owns focus and polls the controller. Browser key events have no actions.
window.addEventListener("keydown", event => {
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);

bridge.addEventListener("message", ({ data }) => {
  switch (data.type) {
    case "catalog":
      systems = data.systems;
      systemIndex = gameIndex = 0;
      area = systems[0]?.games.length ? "games" : "systems";
      all = systems.flatMap(s => s.games.map(g => Object.assign(g, { system: s.name })));
      const lookup = new Map(all.map(g => [g.key, g]));
      recent = readKeys("recent").map(k => lookup.get(k)).filter(Boolean);
      favorites = readKeys("favorites").map(k => lookup.get(k)).filter(Boolean);
      resume(data.last);
      statusLine.textContent = data.message;
      draw();
      break;
    case "select":
      if (data.id >= 0) resume(data.id);
      if (data.id >= 0) diagnostics.hidden = true;
      statusLine.textContent = data.message;
      draw();
      break;
    case "status":
      statusLine.textContent = data.message;
      break;
    case "diagnostics":
      diagnostics.hidden = !data.open;
      details.textContent = data.details;
      break;
    case "input":
      handleInput(data.key);
      break;
  }
});

post("ready");
