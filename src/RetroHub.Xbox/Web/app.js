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
  if (key === "lb" || key === "rb") {
    if (systems.length) setSystem((systemIndex + systems.length + (key === "lb" ? -1 : 1)) % systems.length);
    return;
  }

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

function handleInput(key) {
  if (!diagnostics.hidden) {
    if (key === "b") post("closeDiagnostics");
    return;
  }

  if (key === "b") area = "systems";
  else if (key === "y") post("last");
  else if (key === "a" && area === "games") {
    const game = games()[gameIndex];
    if (game) post("launch", { id: game.id });
  } else move(key);
  render();
}

function makeTile(game) {
  const tile = document.createElement("article");
  tile.className = "tile";
  const art = document.createElement("div");
  art.className = "art";
  const fallback = document.createElement("span");
  fallback.textContent = "Sem capa";
  if (game.cover) {
    const image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.addEventListener("error", () => art.replaceChildren(fallback), { once: true });
    art.append(image);
    image.src = "/cover/" + game.id;
  } else art.append(fallback);
  const name = document.createElement("div");
  name.className = "tile-name";
  name.textContent = game.name;
  tile.append(art, name);
  return tile;
}

function render() {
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

  const game = games()[gameIndex];
  gameName.textContent = game?.name ?? (systems.length ? "Nenhum jogo neste sistema." : "");
  position.textContent = game ? (gameIndex + 1) + " / " + games().length : "";
  if (systems.length === 0 || !game) area = "systems";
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
      selectGame(data.last);
      statusLine.textContent = data.message;
      render();
      break;
    case "select":
      selectGame(data.id);
      if (data.id >= 0) diagnostics.hidden = true;
      statusLine.textContent = data.message;
      render();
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
