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

const preferences = document.querySelector("#preferences");
const rows = Array.from(preferences.querySelectorAll("li"));
const root = document.documentElement;
let row = 0, ready = false, statusTimer, catalogVersion = 0;
const prefs = { theme: "dark", sound: true, motion: !matchMedia("(prefers-reduced-motion: reduce)").matches };
try {
  const saved = JSON.parse(localStorage.getItem("bloom-settings"));
  if (saved?.theme === "light") prefs.theme = "light";
  for (const key of ["sound", "motion"]) if (typeof saved?.[key] === "boolean") prefs[key] = saved[key];
} catch { /* Defaults remain available when storage is disabled. */ }
function applyPrefs() {
  root.dataset.theme = prefs.theme;
  root.dataset.motion = prefs.motion ? "on" : "off";
  rows[0].lastElementChild.textContent = prefs.theme === "dark" ? "Escuro" : "Claro";
  rows[1].lastElementChild.textContent = prefs.sound ? "Ativados" : "Desativados";
  rows[2].lastElementChild.textContent = prefs.motion ? "Ativadas" : "Reduzidas";
  rows.forEach((item, i) => item.classList.toggle("focused", i === row));
}
applyPrefs();
function sound(name) {
  if (prefs.sound) post("sound", { name });
}
function notify(text, persistent = false) {
  clearTimeout(statusTimer);
  statusLine.textContent = text;
  if (!persistent && text) statusTimer = setTimeout(() => { statusLine.textContent = ""; }, 4100);
}
function rescan() {
  ready = false;
  notify("Lendo o SSD…", true);
  post("rescan");
}
function settingsInput(key) {
  if (preferences.hidden) {
    preferences.hidden = false;
    row = 0;
    sound("open");
  } else if (key === "menu" || key === "b") {
    preferences.hidden = true;
    sound("back");
    return;
  } else if (key === "up" || key === "down") {
    row = (row + (key === "up" ? rows.length - 1 : 1)) % rows.length;
    sound("move");
  } else if (key === "a" || ((key === "left" || key === "right") && row < 3)) {
    if (row === 0) prefs.theme = prefs.theme === "dark" ? "light" : "dark";
    if (row === 1) prefs.sound = !prefs.sound;
    if (row === 2) prefs.motion = !prefs.motion;
    sound("open");
    if (row >= 3) {
      preferences.hidden = true;
      if (row === 3) chooseAvatar("view");
      if (row === 4) rescan();
      if (row === 5) post("diagnostics");
      return;
    }
    try { localStorage.setItem("bloom-settings", JSON.stringify(prefs)); }
    catch { notify("Ajustes válidos só nesta sessão."); }
  }
  applyPrefs();
}

const home = document.querySelector("#home");
const library = document.querySelector("main");
const rail = document.querySelector("#rail");
const avatars = document.querySelector("#avatars");
const options = document.querySelector("#options");
const photo = document.querySelector("h1 img");
let avatar = 0, choice = 0, hasPack = false;
function icon(id) {
  return id ? "/avatar/" + id : "/profile.svg";
}
function loadAvatar(available) {
  hasPack = available;
  try { avatar = Number(localStorage.getItem("avatar")); } catch { avatar = 0; }
  if (!available || !Number.isInteger(avatar) || avatar < 0 || avatar > 17) avatar = 0;
  photo.onerror = () => { photo.onerror = null; photo.src = icon(0); };
  photo.src = icon(avatar);
}
function chooseAvatar(key) {
  if (avatars.hidden) {
    choice = avatar;
    avatars.hidden = false;
    document.querySelector("#hint").textContent = hasPack ? "" : "Para usar os 17 ícones, copie BloomAvatars para a raiz do SSD.";
    options.replaceChildren();
    for (let i = 0; i <= (hasPack ? 17 : 0); i++) {
      const img = document.createElement("img");
      img.alt = i ? "Avatar " + i : "Padrão";
      img.onerror = () => { img.dataset.failed = "true"; };
      img.src = icon(i);
      options.append(img);
    }
  } else if (key === "b" || key === "view") {
    avatars.hidden = true;
    return;
  } else if (key === "a") {
    if (!options.children[choice].naturalWidth) {
      document.querySelector("#hint").textContent = "Imagem indisponível. Confira a pasta no SSD.";
      return;
    }
    try { localStorage.setItem("avatar", String(choice)); }
    catch { statusLine.textContent = "Não foi possível salvar o avatar."; }
    avatar = choice;
    photo.src = icon(avatar);
    avatars.hidden = true;
    return;
  } else {
    const next = choice + ({left:-1,right:1,up:-6,down:6}[key] ?? 0);
    if (next >= 0 && next < options.children.length) choice = next;
  }
  Array.from(options.children).forEach((img, i) => img.classList.toggle("focused", i === choice));
}

const caption = document.querySelector("#caption");
const tabs = document.querySelectorAll("nav span");
const action = document.querySelector("#confirm b");
const clock = document.querySelector("time");
function tick() {
  clock.textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
tick();
setInterval(tick, 15000);

let page = 0, cursor = 0;
const positions = [0, 0, 0];
let all = [], recent = [], favorites = [], shelf = [];
function readKeys(name) {
  try {
    const keys = JSON.parse(localStorage.getItem(name));
    if (Array.isArray(keys)) return keys.filter(key => typeof key === "string");
  } catch { /* Storage can be unavailable in WebView. */ }
  return [];
}
function saveKeys(name, list) {
  try {
    const keys = list.map(game => game.key);
    if (name === "favorites" || name === "recent") {
      // Keep favorites that belong to a disconnected drive or an unavailable system.
      const known = new Set(all.map(game => game.key));
      keys.push(...readKeys(name).filter(key => !known.has(key)));
    }
    localStorage.setItem(name, JSON.stringify(name === "recent" ? keys.slice(0, 40) : keys));
  }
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
  cursor = 0;
}
const dock = document.querySelector("#dock");
const help = document.querySelector("#help");
let shortcut = -1, returnPage = 0;
function changePage(index) {
  shortcut = -1;
  if (index === 1 && page !== 1) returnPage = page;
  positions[page] = cursor;
  page = index;
  cursor = positions[page];
  root.dataset.page = String(page);
  // Seed the first visit with one title per system, without claiming it was played.
  const picks = systems.map(s => s.games.find(g => g.cover) ?? s.games[0]).filter(Boolean);
  if (page === 2) { shelf = favorites; cursor = Math.max(0, Math.min(cursor, shelf.length - 1)); return; }
  shelf = [];
  const seen = new Set();
  for (const game of [...recent, ...favorites, ...picks, ...all]) {
    const title = game.name.replace(/\s*\((?:USA|US|Europe|Japan|PT-BR|World)\)$/i, "").trim().toLowerCase();
    const key = game.system + "|" + title;
    if (seen.has(key)) continue;
    shelf.push(game);
    seen.add(key);
    if (shelf.length >= Math.max(12, recent.length)) break;
  }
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
  tabs.forEach((tab, i) => tab.classList.toggle("active", page === i * 2));
  dock.hidden = page === 1;
  Array.from(dock.children).forEach((button, i) => button.classList.toggle("focused", shortcut === i));
  caption.classList.toggle("tip", shortcut >= 0);
  const browsingSystems = page === 1 && area === "systems";
  const selected = page === 1 ? games()[gameIndex] : shelf[cursor];
  document.querySelector("#jump").hidden = page !== 1 || games().length <= visibleGames;
  document.querySelector("#last").hidden = recent.length === 0 || page === 1;
  document.querySelector("#back").hidden = page === 0;
  document.querySelector("#favorite").hidden = !selected || browsingSystems;
  document.querySelector("#favorite b").textContent = favorites.includes(selected) ? "Desfavoritar" : "Favoritar";
  document.querySelector("#confirm").hidden = !selected && all.length > 0;
  action.textContent = !all.length ? "Reler SSD" : browsingSystems ? "Abrir" : "Jogar";
  if (page === 1) {
    render();
    gameName.classList.toggle("heart", favorites.includes(games()[gameIndex]));
    return;
  }
  cursor = Math.max(0, Math.min(cursor, shelf.length - 1));
  const current = shelf[cursor];
  caption.hidden = false;
  const empty = document.querySelector("#empty");
  empty.hidden = !!current;
  empty.textContent = page === 2 ? "" : "SSD";
  empty.classList.toggle("heart", page === 2);
  const visible = new Map(Array.from(rail.children, card => [card.dataset.id, card]));
  const cards = [];
  for (let offset = -1; offset <= 4; offset++) {
    const game = shelf[shelf.length >= 6 ? (cursor + offset + shelf.length) % shelf.length : cursor + offset];
    if (!game) continue;
    const prior = visible.get(String(game.id));
    const tile = prior && Math.abs(Number(prior.dataset.offset) - offset) <= 1 ? prior : makeTile(game);
    tile.dataset.offset = offset;
    tile.classList.toggle("focused", offset === 0 && shortcut < 0);
    cards.push(tile);
  }
  if (rail.children.length !== cards.length || cards.some(card => !card.isConnected)) {
    for (const card of visible.values()) if (!cards.includes(card)) card.remove();
    for (const card of cards) if (!card.isConnected) rail.append(card);
  }
  if (shortcut >= 0) {
    caption.firstElementChild.classList.remove("heart");
    caption.firstElementChild.textContent = dock.children[shortcut].getAttribute("aria-label");
    caption.lastElementChild.textContent = "";
    return;
  }
  caption.firstElementChild.textContent = current?.name ?? (page === 2 ? "Sem favoritos ainda" : "Biblioteca vazia");
  caption.firstElementChild.classList.toggle("heart", favorites.includes(current));
  caption.lastElementChild.textContent = current ?
    [current.system, recent.includes(current) ? "Jogar novamente" : "", (cursor + 1) + " / " + shelf.length].filter(Boolean).join("  ·  ") :
    page === 2 ? "Pressione X em um jogo para guardar aqui." : "Conecte o SSD e pressione A para procurar os jogos.";
}
function dockInput(key) {
  if (key === "up" || key === "b") shortcut = -1;
  if (key === "left" || key === "right") shortcut = (shortcut + (key === "left" ? 5 : 1)) % 6;
  sound(key === "a" ? "open" : key === "b" ? "back" : "move");
  if (key === "a") {
    switch (shortcut) {
      case 0:
        if (!recent.length) return notify("Jogue uma vez para aparecer aqui.");
        changePage(0);
        cursor = 0;
        break;
      case 1:
        if (!all.length) return rescan();
        selectGame(all[Math.floor(Math.random() * all.length)].id);
        changePage(1);
        break;
      case 2: return chooseAvatar("view");
      case 3: changePage(1); break;
      case 4: help.hidden = false; break;
      case 5: return settingsInput("menu");
    }
  }
  draw();
}
function handleInput(key) {
  if (!help.hidden) {
    if (key === "a" || key === "b") { help.hidden = true; sound("back"); }
    return;
  }
  if (!diagnostics.hidden) {
    if (key === "b") post("closeDiagnostics");
    return;
  }
  if (!ready) return;
  if (!avatars.hidden || key === "view" && preferences.hidden) {
    sound(key === "b" ? "back" : key === "a" ? "open" : "move");
    return chooseAvatar(key);
  }
  if (key === "menu" || !preferences.hidden) return settingsInput(key);
  if (shortcut >= 0 && key !== "lb" && key !== "rb") return dockInput(key);
  if (page !== 1 && key === "down") { shortcut = 3; sound("move"); return draw(); }
  if (key === "a" && !all.length) return rescan();
  const before = [page, cursor, area, gameIndex, systemIndex].join("/");
  if (key === "a" && (page === 1 ? games().length : shelf.length)) sound("open");
  if (key === "b") sound("back");
  if (key === "x" && (page === 1 ? area === "games" && games().length : shelf.length)) sound("star");
  if (key === "y") { sound("tab"); return post("last"); }
  if (key === "lb" || key === "rb") changePage(page === 0 ? 2 : 0);
  else if (page === 1) {
    if (key === "b" && area === "systems") changePage(returnPage);
    else if (key === "x" && area === "games") toggleFavorite(games()[gameIndex]);
    else libraryInput(key);
  }
  else if (key === "b") changePage(0);
  else if (key === "left" && shelf.length) cursor = shelf.length >= 6 ? (cursor + shelf.length - 1) % shelf.length : Math.max(0, cursor - 1);
  else if (key === "right" && shelf.length) cursor = shelf.length >= 6 ? (cursor + 1) % shelf.length : Math.min(shelf.length - 1, cursor + 1);
  else if (key === "x") toggleFavorite(shelf[cursor]);
  else if (key === "a" && shelf[cursor]) post("launch", { id: shelf[cursor].id });
  if (before !== [page, cursor, area, gameIndex, systemIndex].join("/") && key !== "a" && key !== "b") {
    sound(key === "lb" || key === "rb" ? "tab" : "move");
  }
  draw();
}

function libraryInput(key) {
  if (key === "lt" || key === "rt") {
    const nextPage = Math.floor(gameIndex / visibleGames) + (key === "lt" ? -1 : 1);
    if (nextPage >= 0 && nextPage * visibleGames < games().length) {
      area = "games";
      gameIndex = Math.min(games().length - 1, nextPage * visibleGames + gameIndex % visibleGames);
    }
    return;
  }
  if (key === "b") area = "systems";
  else if (key === "a" && area === "games") {
    const game = games()[gameIndex];
    if (game) post("launch", { id: game.id });
  } else move(key);
}

function makeTile(game) {
  const tile = document.createElement("article");
  tile.className = "tile";
  tile.dataset.id = game.id;
  const art = document.createElement("div");
  art.className = "art";
  const fallback = document.createElement("span");
  fallback.textContent = "Sem capa";
  fallback.dataset.title = game.name;
  fallback.setAttribute("aria-hidden", "true");
  if (game.cover) {
    const image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.addEventListener("error", () => art.replaceChildren(fallback), { once: true });
    image.src = "/cover/" + game.id + "?v=" + catalogVersion;
    const backdrop = image.cloneNode();
    backdrop.className = "backdrop";
    art.append(backdrop, image);
  } else art.append(fallback);
  tile.setAttribute("aria-label", game.name);
  tile.append(art);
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

  document.querySelector("#system-count").textContent = systems.length > visibleSystems ?
    (systemIndex + 1) + " de " + systems.length + " sistemas" : "";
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
      document.querySelector("footer").hidden = false;
      catalogVersion = Date.now();
      rail.replaceChildren();
      grid.replaceChildren();
      ready = true;
      loadAvatar(data.avatars);
      systems = data.systems;
      const names = { Snes:"Super Nintendo", SegaGenesis:"Mega Drive", GameboyAdvanced:"Game Boy Advance",
        GameboyColor:"Game Boy Color", ps2:"PlayStation 2", MasterSystem:"Master System", NDS:"Nintendo DS", N64:"Nintendo 64" };
      for (const system of systems) system.name = Object.prototype.hasOwnProperty.call(names, system.name) ? names[system.name] : system.name;
      systemIndex = gameIndex = 0;
      area = systems[0]?.games.length ? "games" : "systems";
      all = systems.flatMap(s => s.games.map(g => Object.assign(g, { system: s.name })));
      const lookup = new Map(all.map(g => [g.key, g]));
      recent = readKeys("recent").map(k => lookup.get(k)).filter(Boolean);
      favorites = readKeys("favorites").map(k => lookup.get(k)).filter(Boolean);
      resume(data.last);
      notify(data.message);
      draw();
      break;
    case "launched":
      resume(data.id);
      notify("");
      draw();
      break;
    case "select":
      if (data.id >= 0) resume(data.id);
      if (data.id >= 0) diagnostics.hidden = true;
      notify(data.message);
      draw();
      break;
    case "status":
      notify(data.message);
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

document.querySelector("footer").hidden = true;
post("ready");
