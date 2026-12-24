"use strict";
// Ficha do jogo: arte de fundo, onde ele abre, sinopse, recursos e fotos.
const FEATURES = {
  localCoop:["players","Cooperativo local"], online:["online","Online"], onlineCoop:["online","Cooperativo online"],
  crossplay:["swap","Entre plataformas"], "4k":["screen","4K"], hdr:["screen","HDR"], "60fps":["bolt","60 fps"],
  "120fps":["bolt","120 fps"], series:["chip","Feito para o Series"], anywhere:["screen","Xbox e PC"],
  handheld:["controller","Portátil"], tabletop:["players","Modo mesa"], tv:["screen","Na TV"], motion:["bolt","Movimento"],
  achievements:["trophy","Conquistas"], cloudSaves:["cloudSave","Save na nuvem"]
};
// A versão melhor de um recurso dispensa a mais simples.
const SUPERSEDED = {"60fps":"120fps", online:"onlineCoop"};
const MAX_FEATURES = 5;
// Só estas origens mostram imagem de fora. A lista é a mesma da política de segurança da página.
const IMAGE_ORIGINS = ["https://store-images.s-microsoft.com/","https://assets.nintendo.com/","https://raw.githubusercontent.com/libretro-thumbnails/"];
const safeImage = url => typeof url === "string" && IMAGE_ORIGINS.some(origin => url.startsWith(origin));

/** Dados abertos dos clássicos (sobre.js), no mesmo formato das lojas. */
function classicAbout(game) {
  const data = window.SOBRE, name = game.system + "|" + game.key.split(/[\\/|]/).pop().replace(/\.[^.]+$/,"");
  const found = data?.jogos[name], row = typeof found === "string" ? data.jogos[found] : found;
  if (!row) return {};
  const [text,year,studio,snap,start,title] = row, names = [snap,start];
  const folder = "https://raw.githubusercontent.com/libretro-thumbnails/" + data.fotos[game.system] + "/master/";
  return {text, year, studio, title, classic:true, shots:names.map((n,i) => n && folder + data.pastas[i] + "/" + encodeURIComponent(n) + ".png").filter(Boolean)};
}
function aboutGame(game) {
  if (game.storeGame) return {text:game.description, ...game.storeGame.about};
  if (game.native) return {text:game.description, ...window.LOJAS?.nativos?.["switch-" + game.native.titleId]};
  const about = classicAbout(game.original ?? game);
  // O texto do SSD fala da edição ou do mod; vale mais que o artigo geral.
  return game.description ? {...about, text:game.description, classic:false} : about;
}
const playersLabel = count => count > 1 ? "Até " + count + " no sofá" : "1 jogador";

function badge(icon, text, tone) {
  const pill = label("span","");
  pill.className = "pill " + tone;
  pill.append(icon.endsWith(".svg") ? artwork(icon) : glyph(icon), label("span",text));
  return pill;
}
function gameBadges(game) {
  if (game.storeGame) return [badge("/mark-xbox.svg","Xbox","xbox"), game.storeGame.gamePass && badge("here","Game Pass","good"),
    game.storeGame.cloud && badge("cloud","Nuvem","cloud")];
  if (game.native) return [badge("/mark-switch.svg","Nintendo Switch","switch"),
    game.wanted ? badge("bookmark","Na lista","list") : badge("here","Comprado","good")];
  return [badge("here","Neste aparelho","good"), badge("/mark-xbox.svg","Dev Mode","xbox")];
}
function systemLogo(game) {
  if (game.storeGame || game.native) return null;
  const system = groups.find(g => g.key === "systems")?.items.find(item => item.name === game.system);
  if (!system?.logo) return null;
  const plate = label("div","");
  plate.className = "console";
  plate.dataset.platform = system.folder;
  const img = artwork(system.logo);
  img.alt = game.system;
  plate.append(img);
  return plate;
}
function fact(icon, text, name="") {
  const row = label("div","");
  row.className = "fact";
  row.append(glyph(icon));
  if (name) row.append(label("small",name));
  row.append(label("span",text));
  return row;
}
const hasFeatures = game => !!(game.storeGame || game.native);
const ownProgress = record => [
  record.stage && record.stage !== "Sem marca" && fact("bookmark",record.stage,"Progresso"),
  record.rating && fact("star",record.rating + " / 5","Sua nota")];
function gameFacts(game, about, record) {
  const players = game.tags?.[0] > 0 && fact("players",playersLabel(game.tags[0]));
  if (hasFeatures(game)) {
    const has = new Set(about.features);
    return [players, ...ownProgress(record), ...[...has].filter(f => FEATURES[f] && !has.has(SUPERSEDED[f])).slice(0,MAX_FEATURES).map(f => fact(...FEATURES[f]))];
  }
  const lastSave = ownSave(game)?.history[0];
  return [players,
    game.visual && fact("screen",game.visual),
    fact("cloudSave",separates(game) ? player(partyContext()) : "Compartilhados","Saves"),
    lastSave && fact("clock",stamp(lastSave.date) + " · " + deviceName(lastSave.device),"Último save"),
    record.confirmed && fact("clock",matches(record.confirmed)),
    playedMs(game) >= 60000 && fact("clock",lengthOf(playedMs(game)),"Tempo de jogo"),
    achievementsOf(game) && fact("trophy",achievementsOf(game).won + " de " + achievementsOf(game).total,"Conquistas"),
    ...ownProgress(record),
    game.core && fact("chip",game.core,"Emulador")];
}
function section(name, title, ...content) {
  const block = label("section","");
  block.className = name;
  block.append(label("h3",title), ...content);
  return block;
}
function aboutSection(game, about) {
  const genre = genreOf(game), parts = [];
  if (about.text) parts.push(label("p",about.text));
  if (genre !== "Outros") {
    const line = label("div","");
    line.className = "genre";
    line.append(glyph(GENRES.find(shelf => inGenre(shelf,game))?.icon ?? "gOther"), label("span",genre));
    parts.push(line);
  }
  if (about.classic && about.text) parts.push(label("small","Texto da Wikipédia · CC BY-SA 4.0"));
  return parts.length ? section("about","Sobre o jogo",...parts) : null;
}
function photoSection(about) {
  const shots = (about.shots ?? []).filter(safeImage);
  if (!shots.length) return null;
  const board = label("div","");
  for (const url of shots) {
    const img = artwork(url);
    img.onerror = () => img.remove();
    board.append(img);
  }
  return section("photos" + (about.classic || shots.length < 3 ? " pair" : ""),"Fotos",board);
}
function creditLine(game, about) {
  const line = label("p","");
  line.className = "credits";
  const parts = [game.original && "Mod de " + displayTitle(game.original.name), game.original && game.kind,
    (about.studio || game.developer)?.split(/\s*[|;]\s*/)[0], about.year || game.year];
  for (const part of parts.filter(Boolean)) line.append(label("span",String(part)));
  if (about.rating) {
    const stars = label("span",about.rating.toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1}));
    stars.className = "stars";
    stars.prepend(glyph("star"));
    line.append(stars);
  }
  return line;
}
/** Uma ação de liga e desliga vira só o ícone; o nome fica para o leitor de tela. */
function actionButton(action, focused) {
  const button = label("div","");
  button.className = "action";
  button.setAttribute("role","button");
  button.append(glyph(action.icon));
  if (action.toggle === undefined) button.append(label("strong",action.name));
  else {
    button.classList.add("toggle");
    button.setAttribute("aria-label",action.name);
    button.setAttribute("aria-pressed",String(action.toggle));
  }
  button.classList.toggle("focused",focused);
  return button;
}
function drawDetails(host, game, actions, index, record) {
  const row = label("div","");
  row.className = "actions";
  row.append(...actions.map((action,i) => actionButton(action,i === index)));
  const known = host.querySelector(".details");
  // Mudar só o destaque não recarrega as imagens.
  if (known?.game === game && known.record === JSON.stringify(record)) return known.querySelector(".actions").replaceWith(row);
  const about = aboutGame(game), page = label("div",""), backdrop = label("div",""), work = label("div",""), pills = label("div",""), rest = label("div","");
  page.className = "details";
  page.game = game;
  page.record = JSON.stringify(record);
  const cover = coverUrl(game,true), wide = safeImage(about.hero) ? about.hero : "";
  backdrop.className = "backdrop" + (wide ? "" : " blurred");
  if (wide || cover) backdrop.append(artwork(wide || cover));
  const box = label("div","");
  box.className = "box";
  box.append(cover ? artwork(cover) : glyph("pad"));
  if (cover) box.firstChild.onerror = () => box.replaceChildren(glyph("pad"));
  for (const img of backdrop.children) img.onerror = () => img.remove();
  const title = label("h2",!game.original && about.title || shownName(game));
  title.id = "panel-title";
  pills.className = "pills";
  pills.append(...gameBadges(game).filter(Boolean));
  work.className = "work";
  work.append(...[systemLogo(game),title,creditLine(game,about),pills,row].filter(Boolean));
  const facts = gameFacts(game,about,record).filter(Boolean), grid = label("div","");
  grid.append(...facts);
  const blocks = [aboutSection(game,about), facts.length && section("facts" + (hasFeatures(game) ? "" : " rows"),hasFeatures(game) ? "Recursos" : "Neste jogo",grid), photoSection(about)].filter(Boolean);
  rest.className = "rest";
  rest.dataset.blocks = blocks.length;
  rest.append(...blocks);
  page.append(backdrop,box,work,rest);
  const hints = label("p","");
  hints.append(hint(label("span",""),"A  Escolher       B  Voltar"));
  host.replaceChildren(page,hints);
}
