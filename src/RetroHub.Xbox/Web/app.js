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
  return subset ?? systems[systemIndex]?.games ?? [];
}

function setSystem(index) {
  if (index < 0 || index >= systems.length || systemIndex === index) return;
  systemIndex = index;
  gameIndex = 0;
  statusLine.textContent = "";
}

function selectGame(id) {
  subset = null;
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
  if (key === "left" && gameIndex % columns === 0) { if (!subset) area = "systems"; }
  else if (key === "left") gameIndex--;
  if (key === "right" && gameIndex % columns < columns - 1 && gameIndex < last) gameIndex++;
  if (key === "up" && gameIndex >= columns) gameIndex -= columns;
  if (key === "down" && Math.floor(gameIndex / columns) < Math.floor(last / columns)) {
    gameIndex = Math.min(gameIndex + columns, last);
  }
}

const root = document.documentElement;
let ready = false, statusTimer, catalogVersion = 0;
let playerChosen = false, windowActive = true;
const themes = {auto:"Automático", light:"Claro", dark:"Escuro"};
function readPrefs() {
  const saved = playerChosen ? readValue(scoped("bloom-settings"), {}) : {};
  return {
    theme: Object.keys(themes).includes(saved.theme) ? saved.theme : "auto",
    sound: typeof saved.sound === "boolean" ? saved.sound : true,
    motion: typeof saved.motion === "boolean" ? saved.motion : !matchMedia("(prefers-reduced-motion: reduce)").matches
  };
}
let prefs = readPrefs();
function isDaytime() {
  const hour = new Date().getHours();
  return hour >= 7 && hour < 21;
}
function applyPrefs() {
  root.dataset.theme = prefs.theme === "auto" ? (isDaytime() ? "light" : "dark") : prefs.theme;
  root.dataset.motion = prefs.motion ? "on" : "off";
}
applyPrefs();
let lastMove = -Infinity;
function sound(name) {
  if (!playerChosen || !windowActive || document.hidden || !prefs.sound) return;
  const now = performance.now();
  if (name === "move" && now - lastMove < 160) return;
  lastMove = now;
  post("sound", { name });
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
function setPref(key, value) {
  prefs[key] = value;
  remember(scoped("bloom-settings"),prefs);
  applyPrefs();
  ambient();
  renderPanel();
}

const home = document.querySelector("#home");
const library = document.querySelector("main");
const rail = document.querySelector("#rail");
const avatars = document.querySelector("#avatars");
const options = document.querySelector("#options");
const photo = document.querySelector("h1 img");
let avatarList = [];
let avatar = 0, choice = 0, hasPack = false, avatarRow = 0, avatarColumns = [], avatarShelf = avatarRows([]);
function icon(id) {
  if (id === "party") return "/party.svg";
  return id ? "/avatar/" + id : "/profile.svg";
}
// BloomAvatars/avatars.cfg replaces this list, so new icons only need a new SSD pack.
function readAvatarList(text) {
  try {
    const list = JSON.parse(text).avatars.filter(a => Number.isInteger(a.id) && a.id > 0 && a.id <= 999 &&
      typeof a.franchise === "string" && a.franchise);
    if (list.length) return list;
  } catch { /* The index is optional: older packs only have the numbered images. */ }
  return [["Super Mario", 1, 2, 3, 30], ["Sonic", 4, 29], ["Pokémon", 6, 7], ["Resident Evil", 9, 10],
    ["GTA", 11, 12], ["Atlus", 16, 17, 15], ["God of War", 22, 23], ["Hollow Knight", 19, 20],
    ["Crash", 5], ["Halo", 8], ["DC", 13], ["Final Fantasy", 14], ["Pac-Man", 18], ["Ori", 21], ["JoJo", 24],
    ["Bayonetta", 25], ["Kirby", 26], ["Astro Bot", 27], ["Marvel", 28], ["Donkey Kong", 32]
  ].flatMap(([franchise, ...ids]) => ids.map(id => ({ id, franchise })));
}
// A franchise gets its own row from the second icon on. Memes stay apart, at the end.
function avatarRows(list, recent = []) {
  const groups = new Map(), rows = [], others = [0];
  for (const { id, franchise } of list) groups.set(franchise, [...(groups.get(franchise) ?? []), id]);
  for (const [name, ids] of groups) {
    if (name === "Memes") continue;
    if (ids.length > 1) rows.push({ name, ids });
    else others.push(...ids);
  }
  rows.push({ name: "Outros", ids: others });
  if (groups.has("Memes")) rows.push({ name: "Memes", ids: groups.get("Memes") });
  const known = new Set(list.map(a => a.id));
  const last = Array.isArray(recent) ? [...new Set(recent)].filter(id => known.has(id)) : [];
  return last.length ? [{ name: "Recentes", ids: last }, ...rows] : rows;
}
function recentAvatars(previous, id) {
  return [id, ...(Array.isArray(previous) ? previous : []).filter(other => other !== id)].slice(0, 8);
}
// Each row keeps its own column, like a streaming shelf.
function avatarStep(lengths, row, columns, key) {
  const next = [...columns], count = lengths.length;
  if (key === "up") row = (row + count - 1) % count;
  else if (key === "down") row = (row + 1) % count;
  else if (key === "lb") row = Math.max(0, row - 4);
  else if (key === "rb") row = Math.min(count - 1, row + 4);
  else if (key === "left") next[row] = Math.max(0, next[row] - 1);
  else if (key === "right") next[row] = Math.min(lengths[row] - 1, next[row] + 1);
  return { row, columns: next };
}
function loadAvatar(available, index) {
  hasPack = available;
  if (index !== undefined) avatarList = available ? readAvatarList(index) : [];
  avatar = profileAvatar(profile);
  photo.classList.toggle("party-avatar", selectedProfile());
  photo.onerror = () => { photo.onerror = null; photo.src = icon(0); };
  photo.src = icon(avatar);
  document.querySelector("#player-name").textContent = playerChosen ? profile : "";
}
function drawAvatarRows() {
  options.replaceChildren(...avatarShelf.map(group => {
    const row = document.createElement("section"), name = document.createElement("h3"), strip = document.createElement("div");
    name.textContent = group.name;
    strip.append(...group.ids.map(id => {
      const img = document.createElement("img");
      img.alt = id ? "Avatar " + id : "Padrão";
      // Off-screen rows are hidden, so the SSD is only read for what shows up.
      img.loading = "lazy";
      img.onerror = () => { img.dataset.failed = "true"; };
      img.src = icon(id);
      return img;
    }));
    row.append(name, strip);
    return row;
  }));
}
// Four rows of eight fit on screen; both directions scroll with the focus.
function paintAvatarRows() {
  const top = Math.max(0, Math.min(avatarRow - 1, avatarShelf.length - 4));
  Array.from(options.children).forEach((row, r) => {
    const column = avatarColumns[r], length = avatarShelf[r].ids.length;
    const left = Math.max(0, Math.min(column - 4, length - 8));
    row.hidden = r < top || r >= top + 4;
    row.classList.toggle("current", r === avatarRow);
    row.classList.toggle("less", left > 0);
    row.classList.toggle("more", left + 8 < length);
    Array.from(row.lastElementChild.children).forEach((img, i) => {
      img.hidden = i < left || i >= left + 8;
      img.classList.toggle("focused", r === avatarRow && i === column);
    });
  });
}
function chooseAvatar(key) {
  if (selectedProfile()) return notify("O perfil Festa usa o símbolo da barra.");
  if (avatars.hidden) {
    avatarShelf = avatarRows(avatarList, recentAvatars(readValue(scoped("avatar-recent"), []), avatar));
    avatarColumns = avatarShelf.map(() => 0);
    // Open on the current icon's franchise. The default and hidden duplicates start at the top.
    const home = avatar ? avatarShelf.findIndex(group => group.name !== "Recentes" && group.ids.includes(avatar)) : -1;
    avatarRow = Math.max(0, home);
    if (home >= 0) avatarColumns[home] = avatarShelf[home].ids.indexOf(avatar);
    avatars.hidden = false;
    document.querySelector("#hint").textContent = hasPack ? "" : "Para usar os ícones, copie BloomAvatars para a raiz do SSD.";
    drawAvatarRows();
  } else if (key === "b" || key === "view") {
    avatars.hidden = true;
    return;
  } else if (key === "a") {
    // Still loading is fine; only a file that failed to load is refused.
    if (options.children[avatarRow].lastElementChild.children[avatarColumns[avatarRow]].dataset.failed) {
      document.querySelector("#hint").textContent = "Imagem indisponível. Confira a pasta no SSD.";
      return;
    }
    try { localStorage.setItem(scoped("avatar"), String(choice)); }
    catch { statusLine.textContent = "Não foi possível salvar o avatar."; }
    if (choice) remember(scoped("avatar-recent"), recentAvatars(readValue(scoped("avatar-recent"), []), choice));
    avatar = choice;
    photo.src = icon(avatar);
    avatars.hidden = true;
    return;
  } else {
    const next = avatarStep(avatarShelf.map(group => group.ids.length), avatarRow, avatarColumns, key);
    avatarRow = next.row;
    avatarColumns = next.columns;
  }
  choice = avatarShelf[avatarRow].ids[avatarColumns[avatarRow]];
  paintAvatarRows();
}

const caption = document.querySelector("#caption");
const tabs = document.querySelectorAll("nav span");
const action = document.querySelector("#confirm b");
const clock = document.querySelector("time");
let daytime = isDaytime();
function tick() {
  if (daytime !== isDaytime()) {
    daytime = isDaytime();
    applyPrefs();
    if (ready) ambient();
  }
  clock.textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
tick();
setInterval(tick, 15000);
function syncActivity() {
  tick();
  if (ready) ambient();
}
document.addEventListener("visibilitychange", syncActivity);

let page = 0, cursor = 0;
const positions = [0, 0, 0];
let all = [], mods = [], recent = [], favorites = [], shelf = [];
// Mods stay out of the library. They are reached from the original game, the Mods category or a search.
const everything = () => mods.length ? all.concat(mods) : all;
const findGame = match => all.find(match) ?? mods.find(match);
function separateMods() {
  const originals = new Map();
  mods = [];
  for (const system of systems) {
    const own = system.games;
    for (const g of own) { g.system = system.name; if (!g.base) originals.set(g.key.toLowerCase(), g); }
    system.games = own.filter(g => !g.base);
    for (const g of own) {
      const original = g.base && originals.get(g.base.toLowerCase());
      if (!original) continue;
      g.original = original;
      (original.mods ??= []).push(g);
      mods.push(g);
    }
  }
  const together = g => g.kind === "Coop e multiplayer";
  for (const g of originals.values()) g.mods?.sort((a, b) => together(b) - together(a));
  all = systems.flatMap(s => s.games);
}

// Jogos do Switch. O Xbox mostra a ficha e usa os comprados na Festa, mas quem abre é o Switch.
// Ids negativos nunca coincidem com os do SSD, que o app nativo usa para abrir e achar capas.
function nativeSystem() {
  return {name:"Nintendo Switch",games:window.NATIVOS.map((native,i) => ({
    id:-1001-i, key:"Switch|"+native.titleId, name:native.nome, core:native.comprado ? "Joga no próprio Switch" : "Na lista, ainda não comprado", wanted:!native.comprado,
    description:native.resumo, cover:true, native
  }))};
}
function describeNatives(series) {
  const names = Array.isArray(series) ? series.map(item => item?.name ?? item) : [];
  for (const g of all) if (g.native) {
    const franchise = names.indexOf(g.native.franquia);
    g.controls = g.native.controles;
    g.tags = [g.native.jogadores,g.native.genero,franchise < 0 ? [] : [franchise]];
  }
}

function readKeys(name) {
  try {
    const keys = JSON.parse(localStorage.getItem(scoped(name)));
    if (Array.isArray(keys)) return keys.filter(key => typeof key === "string");
  } catch { /* Storage can be unavailable in WebView. */ }
  return [];
}
function saveKeys(name, list) {
  try {
    const keys = list.map(game => game.key);
    if (name === "favorites" || name === "recent") {
      // Keep favorites that belong to a disconnected drive or an unavailable system.
      const known = new Set(everything().map(game => game.key));
      keys.push(...readKeys(name).filter(key => !known.has(key)));
    }
    localStorage.setItem(scoped(name), JSON.stringify(name === "recent" ? keys.slice(0, 40) : keys));
  }
  catch { statusLine.textContent = "Não foi possível guardar a lista neste Xbox."; }
}
function resume(id) {
  saves.hidden = browse.hidden = true;
  const last = findGame(g => g.id === id);
  if (last) {
    recent = [last, ...recent.filter(g => g !== last)].slice(0, 20);
    saveKeys("recent", recent);
    selectGame((last.original ?? last).id);
  }
  changePage(0);
  cursor = 0;
}
const dock = document.querySelector("#dock");
let shortcut = -1, returnPage = 0;
function changePage(index) {
  shortcut = -1;
  if (index === 1 && page !== 1) returnPage = page;
  positions[page] = cursor;
  page = index;
  cursor = positions[page];
  root.dataset.page = String(page);
  shelf = page === 2 ? favorites : recent;
  cursor = Math.max(0, Math.min(cursor, shelf.length - 1));
}
function toggleFavorite(game) {
  if (!game) return;
  if (favorites.includes(game)) favorites.splice(favorites.indexOf(game), 1);
  else favorites.unshift(game);
  saveKeys("favorites", favorites);
  if (!browse.hidden) paintBrowse();
  if (subset === favorites) {
    rendered.catalog = null;
    gameIndex = Math.max(0, Math.min(gameIndex, favorites.length - 1));
    if (!favorites.length) { subset = null; changePage(returnPage); openBrowse(true); }
  }
  cursor = Math.max(0, Math.min(cursor, shelf.length - 1));
}
// Preserve translation and edition labels. The full filename remains in the game grid.
function displayTitle(name) {
  return name.replace(/(?:\s*\((?:USA|Europe|Japan|World|US|EU|En|Fr|De|Es|It|Ja|Nl|Pt)(?:,\s*(?:USA|Europe|Japan|US|EU|En|Fr|De|Es|It|Ja|Nl|Pt))*\))+$/i, "").trim() || name;
}

// The home reads by columns: newest on the left, two games per column.
const homeRows = 2, homeColumns = 5;
const columnOf = index => Math.floor(index / homeRows);
const rowOf = index => index % homeRows;
function homeMove(index, count, key) {
  if (key === "up") return rowOf(index) ? index - 1 : index;
  if (key === "down") return rowOf(index) < homeRows - 1 ? Math.min(count - 1, index + 1) : index;
  if (key === "left") return index >= homeRows ? index - homeRows : index;
  if (columnOf(index) === columnOf(count - 1)) return index;
  return Math.min(count - 1, index + homeRows);
}
function drawRail() {
  const lastFirst = Math.max(0, columnOf(shelf.length - 1) + 1 - homeColumns);
  const first = Math.max(0, Math.min(lastFirst, columnOf(cursor) - 2));
  const from = Math.max(0, first - 1) * homeRows, to = (first + homeColumns + 1) * homeRows;
  const previous = new Map(Array.from(rail.children, card => [card.dataset.id, card]));
  const cards = shelf.slice(from, to).map((game, i) => {
    const index = from + i, tile = previous.get(String(game.id)) ?? makeTile(game);
    tile.style.setProperty("--column", columnOf(index) - first);
    tile.style.setProperty("--row", rowOf(index));
    tile.classList.toggle("focused", index === cursor && shortcut < 0);
    return tile;
  });
  for (const card of previous.values()) if (!cards.includes(card)) card.remove();
  for (const card of cards) if (!card.isConnected) rail.append(card);
}
// The name follows its game and never leaves the screen or reaches the dock.
function placeCaption() {
  const tile = rail.querySelector(".focused");
  caption.classList.toggle("above", !!tile && rowOf(cursor) > 0);
  if (!tile) return caption.style.removeProperty("left");
  const {offsetLeft, offsetWidth} = tile;
  const column = Number(tile.style.getPropertyValue("--column"));
  const pitch = parseFloat(getComputedStyle(rail).getPropertyValue("--pitch")) * innerWidth / 100;
  const center = offsetLeft + column * pitch + offsetWidth / 2, margin = innerWidth * .02;
  const left = Math.max(margin, Math.min(center - caption.offsetWidth / 2, innerWidth - margin - caption.offsetWidth));
  caption.style.left = left + "px";
  caption.style.setProperty("--arrow", center - left + "px");
}
window.addEventListener("resize", () => { if (page !== 1) placeCaption(); });

function draw() {
  library.hidden = page !== 1;
  home.hidden = page === 1;
  tabs.forEach((tab, i) => tab.classList.toggle("active", page === i * 2));
  dock.hidden = page === 1;
  Array.from(dock.children).forEach((button, i) => button.classList.toggle("focused", shortcut === i));
  caption.classList.toggle("tip", shortcut >= 0);
  const browsingSystems = page === 1 && area === "systems";
  const selected = page === 1 ? games()[gameIndex] : shelf[cursor];
  root.dataset.tint=tintFor(selected?.key||"");
  document.querySelector("#jump").hidden = page !== 1 || games().length <= visibleGames;
  document.querySelector("#last").hidden = !all.length;
  document.querySelector("#back").hidden = page === 0;
  document.querySelector("#favorite").hidden = !selected || browsingSystems;
  document.querySelector("#favorite b").textContent = favorites.includes(selected) ? "Desfavoritar" : "Favoritar";
  document.querySelector("#confirm").hidden = !selected && all.length > 0;
  action.textContent = !all.length ? "Reler SSD" : browsingSystems ? "Abrir" : selected?.wanted ? "Ver situação" : selected?.native ? "Onde jogar" : "Jogar";
  if (page === 1) {
    render();
    gameName.classList.toggle("heart", favorites.includes(games()[gameIndex]));
    return;
  }
  cursor = Math.max(0, Math.min(cursor, shelf.length - 1));
  const current = shelf[cursor];
  caption.hidden = !current && shortcut < 0;
  document.querySelector("#home-actions").hidden = caption.hidden || shortcut >= 0;
  const empty = document.querySelector("#empty");
  empty.hidden = !!current;
  hint(empty, !all.length ? "Conecte o SSD e pressione A para reler" :
    page === 2 ? "Pressione X em um jogo para favoritar" : "A  Biblioteca     ·     Menu  Ajustes     ·     ↑  Perfis");

  drawRail();
  if (shortcut >= 0) {
    caption.firstElementChild.classList.remove("heart");
    caption.firstElementChild.textContent = dock.children[shortcut].getAttribute("aria-label");
    caption.lastElementChild.textContent = "";
    placeCaption();
    return;
  }
  caption.firstElementChild.textContent = current ? current.name : (page === 2 ? "Sem favoritos ainda" : "Biblioteca vazia");
  caption.firstElementChild.classList.toggle("heart", favorites.includes(current));
  caption.lastElementChild.textContent = current ?
    [current.system, recent.includes(current) ? "Jogar novamente" : "", (cursor + 1) + " / " + shelf.length].filter(Boolean).join("  ·  ") :
    hintText(page === 2 ? "Pressione X em um jogo para guardar aqui." : "Conecte o SSD e pressione A para procurar os jogos.");
  placeCaption();
}
const browse = document.querySelector("#browse");
const saves = document.querySelector("#saves");
const categories = document.querySelector("#categories");
const platforms = document.querySelector("#platforms");
let subset = null, groups = [], saved = [], category = 1, pick = 0, sidebar = false, slot = 0, snapshot = "";
const stamp = date => new Date(date).toLocaleString("pt-BR", { day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" });
function label(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function artwork(src) {
  const img = document.createElement("img");
  img.alt = "";
  img.src = src;
  return img;
}
function assignSquare(game, covers) {
  const id = covers?.[game.key];
  game.square = Number.isInteger(id) && id > 0 && id <= 99999 ? id : null;
}
function coverUrl(game, original=false) {
  if (game.native && !game.square) return "/nativo/"+game.native.titleId+"?v="+catalogVersion;
  if (game.square && (!original || !game.cover)) return "/square/"+game.square+"?v="+catalogVersion;
  return game.cover ? "/cover/"+game.id+"?v="+catalogVersion : "";
}
// Fall back before the caller's error handler removes an unavailable image.
document.addEventListener("error", event => {
  const img = event.target;
  if (img.tagName !== "IMG") return;
  const match = /^\/square\/(\d+)\?v=(\d+)$/.exec(img.getAttribute("src") || "");
  if (!match || Number(match[2]) !== catalogVersion) return;
  const id = Number(match[1]), game = all.find(g => g.square === id);
  if (!game) return;
  game.square = null;
  for (const mod of game.mods ?? []) mod.square = null;
  if (game.cover) {
    event.stopImmediatePropagation();
    img.src = coverUrl(game);
  }
}, true);

function setupExtras(raw, artRaw) {
  let art;
  try { art = JSON.parse(artRaw); } catch { art = null; }
  subset = null;
  delete platforms.dataset.page;
  browse.hidden = saves.hidden = true;
  let extras;
  try { extras = JSON.parse(raw); } catch { extras = null; }
  const {url, qr, audit} = extras?.party || {};
  party = {url, qr, audit};
  const { tags, series, logos } = extras ?? {};
  const byPath = new Map();
  for (const g of everything()) {
    const folder = g.key.split("|")[0];
    const name = folder + "|" + g.key.split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
    if (!byPath.has(name)) byPath.set(name, []);
    byPath.get(name).push(g);
    assignSquare(g, art?.covers);
    g.search = fold(g.name);
    g.controls = extras?.tips?.[name];
    g.tags = Array.isArray(tags?.[name]) ? tags[name] : [];
  }
  describeNatives(series);
  for (const g of mods) {
    g.square = g.original.square;
    g.search = fold(g.name + " " + g.original.name);
    g.controls ??= g.original.controls;
    g.tags = [g.kind === "Coop e multiplayer" ? 2 : g.original.tags[0], g.original.tags[1]];
  }
  const systemsList = systems.map((s,index) => {
    const folder = s.games[0]?.key.split("|")[0];
    const logo = logos?.[folder];
    return { ...s, index, folder, logo: typeof logo === "string" && logo.startsWith("data:image/svg+xml;base64,") ? logo : null };
  }).sort((a,b) => b.games.length - a.games.length);
  const franchises = Array.isArray(series) ? series.slice(0,80).map((name,i) => ({
    name: name?.name ?? name, emblem:art?.series?.[name?.name ?? name], image:name?.image, games: all.filter(g => Array.isArray(g.tags[2]) && g.tags[2].includes(i)).sort((a,b)=>(a.year||9999)-(b.year||9999))
  })).filter(s => s.games.length) : [];
  groups = [
    { name:"Todos", games:all },
    { name:"Plataformas", items:systemsList },
    { name:"Franquias", items:franchises },
    { name:"Favoritos", games:favorites },
    { name:"Multiplayer", games:all.filter(g => g.tags[0] >= 2) },
    { name:"Nave e corrida", games:all.filter(g => ["Nave","Corrida"].includes(g.tags[1])) }
  ];
  if (mods.length) groups.push({ name:"Mods", items:modGroups(mods) });
  snapshot = Number.isFinite(Date.parse(extras?.asOf)) ? stamp(extras.asOf) : "";
  const byGame = new Map();
  for (const entry of Array.isArray(extras?.saves) ? extras.saves : []) {
    const editions = byPath.get(entry?.name);
    if (!editions || !Number.isFinite(Date.parse(entry.date))) continue;
    if (!byGame.has(entry.name)) {
      // An extensionless save cannot identify one of several files.
      const game = editions.length === 1 ? editions[0] : {
        key:entry.name, name:entry.name.split("|").pop(), system:editions[0].system
      };
      byGame.set(entry.name, { game, editions, history:[] });
    }
    const history = byGame.get(entry.name).history;
    const repeated = v => v.device === entry.device && (v.date === entry.date || (v.thumb && v.thumb === entry.thumb));
    if (!history.some(repeated)) {
      history.push({ date:entry.date, device:entry.device, thumb:typeof entry.thumb === "string" && entry.thumb.startsWith("data:image/png;base64,") ? entry.thumb : null });
    }
  }
  saved = [...byGame.values()];
  for (const { history } of saved) history.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  slot = 0;
}
function modGroups(list) {
  const kinds = new Map();
  for (const g of list) {
    const kind = g.kind || "Outros";
    if (!kinds.has(kind)) kinds.set(kind, []);
    kinds.get(kind).push(g);
  }
  return [...kinds].map(([name, games]) => ({ name, games }))
    .sort((a, b) => (b.name === "Coop e multiplayer") - (a.name === "Coop e multiplayer") || b.games.length - a.games.length);
}
function gridMove(index, length, width, key) {
  const column = index % width;
  if (key === "left" && column) return index - 1;
  if (key === "right" && column < width - 1 && index + 1 < length) return index + 1;
  if (key === "up" && index >= width) return index - width;
  if (key === "down" && index - column + width < length) return Math.min(index + width, length - 1);
  return index;
}

function openBrowse(restore = false) {
  if (!restore) { category = 1; pick = 0; sidebar = false; }
  groups[3].games = favorites;
  browse.hidden = false;
  paintBrowse();
}
function paintBrowse() {
  const group = groups[category];
  const list = group.items ?? group.games;
  document.querySelector("#browse-card").hidden = !group.games || sidebar || !list.length;
  document.querySelector("#browse-action").textContent = group.games && !sidebar && list.length ? (list[pick]?.wanted ? "Ver situação" : list[pick]?.native ? "Onde jogar" : "Jogar") : "Abrir";
  if (!list.length) sidebar = true;
  pick = Math.max(0, Math.min(pick, list.length - 1));
  categories.replaceChildren(...groups.map((g,i) => {
    const item = label("div",g.name);
    item.append(label("b",(g.items ?? g.games).length.toLocaleString("pt-BR")));
    item.classList.toggle("current",category === i);
    item.classList.toggle("focused",category === i && sidebar);
    return item;
  }));
  const start = Math.floor(pick / 9) * 9;
  browse.querySelector("h3").textContent = group.name + (list.length ? "    ·    " + (pick + 1) + " / " + list.length : "");
  const pageKey = category + "/" + start;
  const reuse = platforms.dataset.page === pageKey && category !== 3;
  if (reuse) {
    Array.from(platforms.children).forEach((tile,i) => tile.classList.toggle("focused", !sidebar && pick === start+i));
    return;
  }
  platforms.dataset.page = pageKey;

  platforms.replaceChildren(...list.slice(start,start+9).map((entry,i) => {
    const tile = document.createElement("article");
    tile.dataset.platform = entry.folder ?? "";
    if (!entry.games) {
      tile.classList.add("game-preview");
      tile.setAttribute("aria-label", gameLabel(entry));
      if (entry.square || entry.cover) {
        const img = artwork(coverUrl(entry));
        img.onerror = () => img.remove();
        tile.append(img);
      }
      const meta = label("div","");
      meta.append(label("strong",entry.name),label("small",entry.system));
      tile.append(meta);
    } else if (entry.logo) {
      const img = artwork(entry.logo);
      img.alt = entry.name;
      img.onerror = () => img.replaceWith(label("strong",entry.name));
      tile.append(img);
    } else {
      const badge = entry.emblem;
      if (typeof badge?.image === "string" && badge.image.startsWith("data:image/webp;base64,") &&
          [badge.a,badge.b].every(c => /^#[a-f0-9]{6}$/i.test(c))) {
        tile.classList.add("series","emblem");
        tile.style.setProperty("--a",badge.a);
        tile.style.setProperty("--b",badge.b);
        const mark = artwork(badge.image);
        mark.onerror = () => mark.remove();
        tile.append(mark);
      } else if (typeof entry.image === "string" && entry.image.startsWith("data:image/webp;base64,")) {
        tile.classList.add("series");
        tile.append(artwork(entry.image));
      }
      tile.append(label("strong",entry.name));
    }
    if (entry.games) tile.append(label("small",entry.games.length.toLocaleString("pt-BR") + (entry.games.length === 1 ? " jogo" : " jogos")));
    if (!sidebar && pick === start+i) tile.classList.add("focused");
    return tile;
  }));
  if (!list.length) platforms.append(hint(label("p",""),category === 3 ? "Use X para favoritar um jogo." : "Sem jogos nesta categoria."));
}
function browseInput(key) {
  const group = groups[category];
  const list = group.items ?? group.games;
  const before = [category,pick,sidebar].join("/");
  if (key === "b") { sound("back"); browse.hidden = true; return draw(); }
  if (sidebar) {
    if (key === "up" || key === "down") {
      category = (category + (key === "up" ? groups.length - 1 : 1)) % groups.length;
      pick = 0;
    } else if (list.length && (key === "right" || key === "a")) {
      sidebar = false;
      if (group.games && key === "a") return enterGames(group,0);
    }
  } else if (key === "left" && pick % 3 === 0) sidebar = true;
  else if (key === "view" && group.games) return openCard(list[pick]);
  else if (key === "a" && list.length) return group.games ? launchGame(list[pick]) : enterGames(list[pick],0);
  else {
    if (key === "lt" || key === "rt") {
      const start = Math.floor(pick / 9) * 9 + (key === "lt" ? -9 : 9);
      if (start >= 0 && start < list.length) pick = Math.min(start + pick % 9, list.length - 1);
    } else pick = gridMove(pick, list.length, 3, key);
  }
  if (before !== [category,pick,sidebar].join("/")) sound(key==="a"?"open":"move");
  paintBrowse();
}
function enterGames(group,index) {
  if (!group.games.length) return;
  sound("open");
  browse.hidden = true;
  subset = group.index == null ? group.games : null;
  if (!subset) systemIndex = group.index;
  gameIndex = index;
  area = "games";
  changePage(1);
  draw();
}
function openSaves() {
  if (!playerChosen || partyContext()) return notify(saveNotice());
  saves.hidden = false;
  const count = document.querySelector("#saved-count");
  count.textContent = snapshot ? saved.length + (saved.length === 1 ? " jogo" : " jogos") + "  ·  Índice de " + snapshot : "Índice indisponível";
  const rail = document.querySelector("#cartridges");
  const info = document.querySelector("#save-info");
  rail.replaceChildren();
  info.replaceChildren();
  document.querySelector("#save-position").textContent = saved.length ? (slot + 1) + " / " + saved.length : "";
  if (!saved.length) {
    info.append(label("p",snapshot ? "Nenhum save do índice corresponde aos jogos deste SSD." : "Copie o índice Bloom.cfg para BloomAvatars no SSD."));
    return;
  }
  for (const {game,history} of [...saved.slice(slot), ...saved.slice(0,slot)].slice(0,6)) {
    const tile = document.createElement("article");
    const cart = document.createElement("div");
    cart.dataset.platform = game.key.split("|")[0];
    const cover = coverUrl(game) || history[0].thumb;
    cart.append(cover ? artwork(cover) : label("small",game.name));
    tile.append(cart);
    rail.append(tile);
  }
  const {game,editions,history} = saved[slot];
  const [latest,...older] = history;
  if (latest.thumb) info.append(artwork(latest.thumb));
  else if (game.cover || game.square) {
    const cover = artwork(coverUrl(game));
    cover.className = "save-cover";
    cover.onerror = () => cover.remove();
    info.append(cover);
  }
  const summary = document.createElement("div");
  summary.append(label("strong",game.name),label("small",game.system+" · "+saveNotice()),
    label("small",(latest.device === "xbox" ? "Xbox" : latest.device === "switch" ? "Switch" : "Servidor") + " · " + stamp(latest.date)),
    hint(label("b",""),editions.length>1?"A   Escolher edição":"A   Abrir jogo"));
  info.append(summary);
  const previous = document.createElement("aside");
  previous.append(label("small","Capturas anteriores"));
  if (!older.length) return;
  for (const v of older.slice(0,2)) {
    const fig = document.createElement("figure");
    if (v.thumb) fig.append(artwork(v.thumb));
    fig.append(label("small",stamp(v.date)));
    previous.append(fig);
  }
  info.append(previous);
}
function savesInput(key) {
  if (key === "b") { saves.hidden = true; return sound("back"); }
  if (!saved.length) return;
  if (key === "a") {
    const {game,editions} = saved[slot];
    if (editions.length>1) return showPanel("editions",editions);
    return launchGame(game);
  }
  if (key === "left" || key === "right") {
    slot = (slot + (key === "left" ? saved.length - 1 : 1)) % saved.length;
    sound("move");
    openSaves();
  }
}

function dockInput(key) {
  if (!["up","left","right","a","b"].includes(key)) return;
  if (key === "up" || key === "b") shortcut = -1;
  if (key === "left" || key === "right") shortcut = (shortcut + (key === "left" ? -1 : 1) + dock.children.length) % dock.children.length;
  sound(key === "a" ? ({4:"controls"}[shortcut] ?? "open") : key === "b" ? "back" : "move");
  if (key === "a") {
    switch (shortcut) {
      case 0: openSaves(); break;
      case 1: return showPanel("filter",{players:selectedProfile()?2:0});
      case 2: return showPanel("personal");
      case 3: openBrowse(); break;
      case 4: return showPanel("pad");
      case 5: return showPanel("party");
      case 6: return showPanel("center");
    }
  }
  draw();
}
function handleInput(key) {
  if (resetIdle()) return;
  if (pendingLaunch) {
    if (!pendingLaunch.acceptedAt) {
      if (!launchUnanswered()) return;
      notify("O jogo não respondeu. Se ele travou, feche o emulador antes de abrir outro.",true);
    }
    // Continued navigation without leaving Bloom is not a return.
    abandonLaunch();
  }
  if (trail.length) return panelInput(key);
  if (!browse.hidden) {
    if (key === "y") return quickSearch(groups[category]?.games);
    return browseInput(key);
  }
  if (!saves.hidden) return savesInput(key);
  if (!diagnostics.hidden) {
    if (key === "b") post("closeDiagnostics");
    return;
  }
  if (!ready) return;
  if (avatars.hidden) {
    if (key === "menu") return showPanel("center");
    if (key === "view" && shortcut < 0 && currentGame() && (page !== 1 || area === "games")) return openCard(currentGame());
    if (key === "up" && shortcut < 0 && page !== 1 && !rowOf(cursor)) { sound("user"); return showPanel("profiles"); }
  }
  if (!avatars.hidden || key === "view") {
    const wasHidden=avatars.hidden, oldFocus=avatarRow+":"+choice;
    chooseAvatar(key);
    if (wasHidden) sound("user");
    else if (avatars.hidden) sound(key==="a"?"open":"back");
    else if (oldFocus!==avatarRow+":"+choice) sound(key==="lb"||key==="rb"?"tab":"move");
    return;
  }
  if (shortcut >= 0 && key !== "y" && key !== "lb" && key !== "rb") return dockInput(key);
  if (page !== 1 && ["up","down","left","right"].includes(key) && shelf.length) {
    const next = homeMove(cursor, shelf.length, key);
    if (next !== cursor) { cursor = next; sound("move"); return draw(); }
  }
  if (page !== 1 && key === "down") { shortcut = 3; sound("move"); return draw(); }
  if (key === "a" && !all.length) return rescan();
  if (page !== 1 && !shelf.length && key === "a") return openBrowse();
  const before = [page, cursor, area, gameIndex, systemIndex].join("/");
  if (key === "a" && page === 1 && area === "systems") sound("open");
  if (key === "b" && page !== 0) sound("back");
  if (key === "x" && (page === 1 ? area === "games" && games().length : shelf.length)) sound("star");
  if (key === "y" && all.length) return quickSearch(page === 1 ? games() : null);
  if (key === "lb" || key === "rb") { subset = null; changePage(page === 0 ? 2 : 0); }
  else if (page === 1) {
    if (key === "b" && (area === "systems" || subset)) { subset = null; changePage(returnPage); openBrowse(true); return; }
    else if (key === "x" && area === "games") toggleFavorite(games()[gameIndex]);
    else libraryInput(key);
  }
  else if (key === "b") changePage(0);
  else if (key === "x") toggleFavorite(shelf[cursor]);
  else if (key === "a" && shelf[cursor]) launchGame(shelf[cursor]);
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
    if (game) launchGame(game);
  } else move(key);
}

function gameLabel(game) {
  return game.name + " · " + game.system;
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
  if (game.cover || game.square) {
    const image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.addEventListener("error", () => art.replaceChildren(fallback), { once: true });
    image.src = coverUrl(game);
    if (!game.square) {
      const backdrop = image.cloneNode();
      backdrop.className = "backdrop";
      art.append(backdrop);
    }
    art.append(image);
  } else art.append(fallback);
  tile.setAttribute("aria-label", gameLabel(game));
  tile.append(art);
  return tile;
}

function render() {
  const game = games()[gameIndex];
  if (!game) area = "systems";

  const firstSystem = Math.max(0, Math.min(systemIndex - 4, systems.length - visibleSystems));
  const firstGame = Math.floor(gameIndex / visibleGames) * visibleGames;
  library.classList.toggle("filtered", !!subset);
  const newCatalog = rendered.catalog !== systems || rendered.subset !== subset;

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
  rendered = { subset, system: systemIndex, firstGame, firstSystem, catalog: systems };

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
  position.textContent = game ? (game.year ? game.year + "  ·  " : "") + (gameIndex + 1) + " / " + games().length : "";
}

// Both native VirtualKey names and browser keys use the controller's action path.
function keyboardKey(name) {
  return {
    left:"left", right:"right", up:"up", down:"down", enter:"a", " ":"a", space:"a",
    escape:"b", back:"b", backspace:"b", x:"x", y:"y", f2:"view", f10:"menu",
    q:"lb", e:"rb", pageup:"lt", pagedown:"rt"
  }[name.toLowerCase().replace(/^arrow/, "")];
}
function keyboardInput(name, repeat) {
  const key = keyboardKey(name);
  if (!key) return false;
  if (!repeat || ["up","down","left","right","lt","rt"].includes(key)) handleInput(key);
  return true;
}

// Keep focus on the active layer when a list is rebuilt or a panel closes.
function syncFocus() {
  if (!ready) return;
  const overlay = [panel(),diagnostics,avatars,saves,browse].find(el=>!el.hidden);
  for (const el of document.body.children) {
    if (el !== statusLine) el.inert = !!overlay && el !== overlay;
  }
  const selected = overlay ? overlay.querySelector(".focused") :
    document.querySelector("#dock .focused") || (page === 1 ? library : rail).querySelector(".focused");
  const target = selected || overlay || document.querySelector("#empty");
  if (document.activeElement === target) return;
  if (selected && target.tagName !== "BUTTON") target.setAttribute("role","button");
  target.tabIndex = -1;
  target.focus({preventScroll:true});
}
window.addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey || !keyboardKey(event.key)) return;
  usePad("keyboard");
  keyboardInput(event.key,event.repeat);
  event.preventDefault();
  syncFocus();
}, true);

bridge.addEventListener("message", ({ data }) => {
  switch (data.type) {
    case "catalog":
      document.querySelector("footer").hidden = false;
      catalogVersion = Date.now();
      rail.replaceChildren();
      grid.replaceChildren();
      ready = true;
      loadAvatar(data.avatars, data.avatarIndex ?? "");
      systems = data.systems;
      const names = { Snes:"Super Nintendo", SegaGenesis:"Mega Drive", GameboyAdvanced:"Game Boy Advance",
        GameboyColor:"Game Boy Color", ps2:"PlayStation 2", MasterSystem:"Master System", NDS:"Nintendo DS", N64:"Nintendo 64" };
      for (const system of systems) system.name = Object.prototype.hasOwnProperty.call(names, system.name) ? names[system.name] : system.name;
      // Sem o SSD a tela pede para conectar, então a prateleira do Switch espera por ele.
      if (window.NATIVOS?.length && systems.some(system => system.games.length)) systems.push(nativeSystem());
      systemIndex = gameIndex = 0;
      area = systems[0]?.games.length ? "games" : "systems";
      separateMods();
      setupExtras(data.extras, data.artIndex);
      capacity = data.capacity || "";
      resetPartyScreen();
      const lookup = new Map(everything().map(g => [g.key, g]));
      recent = readKeys("recent").map(k => lookup.get(k)).filter(Boolean);
      favorites = readKeys("favorites").map(k => lookup.get(k)).filter(Boolean);
      refreshProfile();
      closePanel();
      resume(recent[0]?.id ?? (profile === "Pedro" && readValue("active-profile", null) === null ? data.last : -1));
      notify(data.message);
      draw();
      if (!playerChosen) {
        if (recoverLaunch(data.returnedAttempt)) refreshProfile();
        else showPanel("welcome", null, profiles.indexOf(profile));
      } else resumeQuestion();
      ambient();
      resetIdle();
      break;
    case "launchFailed":
    case "launched":
    case "select":
      dispatchResult(data);
      break;
    case "partyState":
      receivePartyScreen(data.state);
      break;
    case "active":
      windowActive = data.active;
      syncActivity();
      launchActivity(data.active);
      if (data.active) {
        resetIdle();
        if (live) receivePartyScreen(null);
        pollPanel();
      }
      else { clearTimeout(idle); clearInterval(slide); }
      break;
    case "musicUnavailable":
      if (requestedTrack && requestedTrack === data.track) {
        notify(data.track === "ssd" ? "Não foi possível tocar BloomAvatars/music.wav no SSD." :
          "Faixa indisponível neste pacote do Bloom.");
      }
      break;
    case "status":
      notify(data.message);
      break;
    case "diagnostics":
      diagnostics.hidden = !data.open;
      details.textContent = data.details;
      break;
    case "keyboard":
      usePad("keyboard");
      keyboardInput(data.key, data.repeat);
      break;
    case "input":
      usePad(data.pad || "xbox", data.model);
      handleInput(data.key);
      break;
  }
  syncFocus();
});

document.querySelector("footer").hidden = true;
document.querySelector("#player").addEventListener("click", () => {
  if (ready && !pendingLaunch && !trail.length && avatars.hidden && browse.hidden && saves.hidden && diagnostics.hidden)
    showPanel("profiles", null, profiles.indexOf(profile));
  syncFocus();
});
choosePad(readValue("pad", "auto"));
post("ready");
