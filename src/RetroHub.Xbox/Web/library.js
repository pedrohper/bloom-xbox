"use strict";

const libraryDevices = {xbox:"Xbox", switch:"Switch", celular:"Celular"};
const libraryTitle = "Jogos dos aparelhos";
const libraryOriginal = "Este jogo já estava no SSD. O Bloom não apaga.";
const libraryRemoveNotice = "Tirar deste aparelho? Ele continua no servidor e seus saves ficam guardados.";
const libraryDeviceIds = Object.keys(libraryDevices);
const libraryFolderIds = {nes:"nes",snes:"snes",n64:"n64",gamecube:"gc",wii:"wii",gameboycolor:"gbc",
  gameboyadvanced:"gba",nds:"nds",segagenesis:"megadrive",mastersystem:"mastersystem",dreamcast:"dreamcast",
  ps1:"psx",psp:"psp",ps2:"ps2"};
const libraryId = game => game.console + "/" + game.arquivo;
const libraryKey = id => String(id).toLowerCase();
const libraryRule = game => "jogo:" + libraryId(game);

function resolveLibraryGames(list, rules, favorites = new Set()) {
  const exact = new Map(Object.entries(rules).filter(([key])=>key.startsWith("jogo:"))
    .map(([key,value])=>[libraryKey(key),value]));
  // Tirar uma versão vale para o jogo: um grupo ligado não traz outra versão no lugar.
  const asked = new Set(list.filter(game=>exact.has(libraryKey(libraryRule(game)))).map(libraryEdition));
  const editions = new Map();
  for (const game of list) {
    const direct = exact.get(libraryKey(libraryRule(game)));
    if (!direct && asked.has(libraryEdition(game))) continue;
    const favorite = favorites.has(libraryKey(libraryId(game))) || favorites.has(libraryEdition(game));
    if (!(direct?.valor ?? (rules.tudo?.valor || (rules.favoritos?.valor && favorite) ||
      rules["console:" + game.console]?.valor || game.franchises?.some(name=>rules["franquia:" + name]?.valor)))) continue;
    const key = libraryEdition(game);
    const choice = editions.get(key);
    const rank = libraryEditionRank(game);
    const at = direct?.valor ? direct.at : -1;
    if (!choice || at > choice.at || (at === choice.at &&
        (rank > choice.rank || (rank === choice.rank && libraryId(game) < libraryId(choice.game)))))
      editions.set(key,{game,at,rank});
  }
  return [...editions.values()].map(({game})=>game);
}

function libraryEdition(game) {
  const title = (game.titulo || game.arquivo.split("/").pop().replace(/\.[^.]+$/, ""))
    .replace(/\s*\((?:USA|Europe|Japan|World|Brazil|PT-BR|PT|US|EU|En|Fr|De|Es|It|Ja|Nl|Rev\s+\w+|v\d+(?:\.\d+)*)(?:[, -]+(?:USA|Europe|Japan|World|Brazil|PT-BR|PT|US|EU|En|Fr|De|Es|It|Ja|Nl))*\)/gi,"")
    .replace(/\s*\[(?:PT-BR|!)\]/gi,"");
  return game.console + "/" + fold(title);
}

function libraryEditionRank(game) {
  const file = game.arquivo.split("/").pop();
  const language = /\b(?:PT-BR|Brazil)\b/i.test(file) ? 50 : /\bUSA\b/i.test(file) ? 30 :
    /\bWorld\b/i.test(file) ? 20 : /\bEurope\b/i.test(file) ? 10 : 0;
  const format = file.split(".").pop().toLowerCase();
  return (/^m3u$/.test(format) ? 100 : 0) + language + (format === "chd" ? 2 : 0);
}

function mergeLibraryRules(remote, pending) {
  const rules = {...remote}, remaining = {};
  for (const [key, change] of Object.entries(pending)) {
    if ((remote[key]?.at ?? -1) >= change.at) continue;
    rules[key] = remaining[key] = change;
  }
  return {rules, pending:remaining};
}

const libraryBytes = bytes => {
  if (bytes == null) return "Espaço desconhecido";
  const units = ["B","KB","MB","GB","TB"];
  const unit = Math.min(units.length-1,Math.floor(Math.log10(Math.max(1,bytes))/3));
  return (bytes/1000**unit).toLocaleString("pt-BR",{maximumFractionDigits:unit?1:0})+" "+units[unit];
};
const librarySpaceMessage = missing => "Sem espaço no SSD. Faltam "+libraryBytes(missing)+".";
const librarySize = games => games.reduce((size,game)=>size+game.bytes,0);
const libraryPending = () => readValue("bloom-library-pending",{});
const libraryOffline = "Biblioteca sem conexão. As mudanças ficam guardadas neste Xbox.";
let libraryState = {enabled:false}, libraryServer = null, libraryList = [], libraryOnline = false, libraryError = "";
let librarySyncRequest = null, librarySequence = 0, libraryTimer, libraryOwner = false;
let libraryJob = null, libraryProblem = null, libraryActions = [];
let libraryFailures = new Map(); // jogo → quando tentar de novo
let libraryFranchises = new Map(), libraryEnriched = [];
let libraryOther = {};
let libraryLocalIds = new Set(), libraryOwnedIds = new Set();
const libraryScreen = () => libraryOwner && libraryState.enabled;
const libraryActive = () => libraryScreen() && windowActive && !document.hidden && !pendingLaunch;
const libraryRules = device => mergeLibraryRules(
  libraryServer?.aparelhos.find(item=>item.id===device)?.regras ?? {}, libraryPending()[device] ?? {}).rules;
const libraryConsole = id => libraryServer?.consoles?.find(item=>item.id===id)?.nome ?? id.toUpperCase();

function libraryProfileChanged() {
  const enabled = playerChosen && profile === profiles[0];
  if (libraryOwner === enabled) return;
  libraryOwner = enabled;
  post("libraryProfile",{enabled});
  if (enabled) scheduleLibrarySync();
  else {
    libraryOnline = false;
    librarySyncRequest = null;
    libraryOther = {};
  }
}

function scheduleLibrarySync() {
  clearTimeout(libraryTimer);
  if (libraryScreen()) libraryTimer = setTimeout(syncLibrary, 200);
}

function syncLibrary() {
  if (!libraryActive() || librarySyncRequest) return;
  const pending = Object.entries(libraryPending()).flatMap(([aparelho,rules])=>
    Object.entries(rules).map(([regra,change])=>({aparelho,regra,...change})));
  const changes = pending.slice(0,512);
  librarySyncRequest = {id:++librarySequence, pending, actions:libraryActions.slice()};
  post("librarySync",{request:librarySyncRequest.id,body:JSON.stringify({
    mudancas:changes, ...(libraryActions.length ? {acoes:librarySyncRequest.actions} : {})
  })});
}

function changeLibraryRule(device, rule, value) {
  const allPending = libraryPending();
  const at = Math.max(Date.now(), (libraryRules(device)[rule]?.at ?? 0)+1);
  allPending[device] = {...allPending[device], [rule]:{valor:value,at}};
  remember("bloom-library-pending",allPending);
  if (device === "xbox") pauseUnwantedDownload();
  if (rule.startsWith("jogo:")) {
    libraryProblem = null;
    libraryFailures.delete(libraryKey(rule.slice(5)));
  }
  scheduleLibrarySync();
  runLibraryQueue();
  renderLibraryIfOpen();
}

function acceptLibrarySync(data) {
  const sent = librarySyncRequest;
  if (!sent || sent.id !== data.request) return;
  librarySyncRequest = null;
  if (data.answer?.eu === "xbox" && Array.isArray(data.answer.aparelhos)) {
    libraryServer = data.answer;
    const pending = libraryPending();
    for (const device of data.answer.aparelhos) {
      if (!libraryDeviceIds.includes(device.id)) continue;
      pending[device.id] = mergeLibraryRules(device.regras ?? {},pending[device.id] ?? {}).pending;
    }
    remember("bloom-library-pending",pending);
    libraryActions = libraryActions.filter(action=>!sent.actions.includes(action));
    if (data.answer.erros?.length) notify(data.answer.erros.join(" · "));
  }
  const wasOnline = libraryOnline;
  libraryOnline = !!data.answer && Array.isArray(data.jogos);
  libraryError = data.error || "";
  if (libraryError && wasOnline && !libraryOnline) notify(libraryError);
  if (libraryOnline) {
    libraryList = data.jogos;
    describeLibraryGames();
    const snapshot = new Map(sent.pending.map(change=>[change.aparelho+"|"+change.regra,change.at]));
    const pending = Object.entries(libraryPending()).flatMap(([device,rules])=>
      Object.entries(rules).map(([rule,change])=>[device+"|"+rule,change.at]));
    if (pending.some(([key,at])=>snapshot.get(key)!==at) ||
        (sent.pending.length>512 && pending.length<sent.pending.length) || libraryActions.length) scheduleLibrarySync();
    pauseUnwantedDownload();
    if (!wasOnline) {
      libraryFailures.clear();
      if (libraryProblem?.state === "error") libraryProblem = null;
    }
    if (libraryProblem?.retryAt <= Date.now()) libraryProblem = null;
  }
  renderLibraryIfOpen();
  runLibraryQueue();
}

function setLibraryFranchises(tags, series) {
  libraryFranchises = new Map();
  if (!tags || !Array.isArray(series)) return describeLibraryGames();
  for (const [key, values] of Object.entries(tags)) {
    const separator = key.indexOf("|");
    const console = libraryFolderIds[key.slice(0,separator).toLowerCase()];
    if (!console || !Array.isArray(values?.[2])) continue;
    const arquivo = key.slice(separator+1);
    const edition = libraryEdition({console,arquivo,titulo:arquivo});
    const names = values[2].map(index=>series[index]?.name ?? series[index]).filter(name=>typeof name==="string" && name);
    if (names.length) libraryFranchises.set(edition,[...new Set([...(libraryFranchises.get(edition) ?? []),...names])]);
  }
  describeLibraryGames();
}

function describeLibraryGames() {
  libraryEnriched = libraryList.map(game=>({...game,franchises:libraryFranchises.get(libraryEdition(game)) ?? []}));
}

const libraryGames = () => libraryEnriched;

function libraryDesired(device = "xbox") {
  const known = new Set();
  for (const game of favorites) {
    if (!game.libraryId) continue;
    known.add(libraryKey(game.libraryId));
    const [console, ...file] = game.libraryId.split("/");
    known.add(libraryEdition({console,arquivo:file.join("/")}));
  }
  // A marca de favorito continua valendo depois que a edição sai do SSD.
  for (const key of readKeys("favorites")) {
    const match = libraryKeyToId(key);
    if (!match) continue;
    known.add(libraryKey(match));
    const [console, ...file] = match.split("/");
    known.add(libraryEdition({console,arquivo:file.join("/")}));
  }
  return resolveLibraryGames(libraryGames(),libraryRules(device),known);
}

function libraryKeyToId(key) {
  const [folder,path] = key.split("|");
  if (!folder || !path) return "";
  const console = libraryFolderIds[folder.toLowerCase()];
  if (!console) return "";
  const parts = path.split(/[\\/]/);
  const inLibrary = parts[0]?.toLowerCase() === "retropasslibrary";
  if (inLibrary) parts.shift();
  if (parts[0]?.toLowerCase() === folder.toLowerCase()) parts.shift();
  else if (!(inLibrary && parts.length===1)) return "";
  if (/^Bloom-jogo-[a-f0-9]+$/i.test(parts[0] ?? "")) parts.shift();
  return parts.length ? console+"/"+parts.join("/") : "";
}

/** O que a pessoa pediu pelo nome vem antes do que veio por grupo; o pedido mais novo, primeiro. */
function libraryQueue() {
  const rules = libraryRules("xbox");
  const asked = game => rules[libraryRule(game)]?.at ?? -1;
  return libraryDesired().filter(game=>!libraryLocalIds.has(libraryKey(libraryId(game))))
    .sort((a,b)=>asked(b)-asked(a));
}

function nextLibraryJob() {
  const ready = id => !(libraryFailures.get(libraryKey(id)) > Date.now());
  // Só um pedido para o próprio jogo apaga. Desligar um grupo para de baixar e deixa o que já veio.
  for (const [rule, {valor}] of Object.entries(libraryRules("xbox"))) {
    const id = rule.slice(5);
    if (rule.startsWith("jogo:") && valor === false && libraryOwnedIds.has(libraryKey(id)) && ready(id))
      return {id,type:"libraryRemove"};
  }
  if (!libraryOnline || (libraryProblem?.state === "space" && libraryProblem.retryAt > Date.now())) return null;
  const next = libraryQueue().find(game=>ready(libraryId(game)));
  return next ? {id:libraryId(next),type:"libraryDownload"} : null;
}

function pauseUnwantedDownload() {
  if (libraryJob?.type !== "libraryDownload") return;
  const id = libraryKey(libraryJob.id);
  if (!libraryDesired().some(game=>libraryKey(libraryId(game))===id)) post("libraryPause");
}

function runLibraryQueue() {
  if (!libraryActive() || !libraryState.ssd || libraryJob) return;
  const next = nextLibraryJob();
  if (!next) return;
  libraryJob = {...next,state:"starting",done:0,total:0};
  post(next.type,{id:next.id});
}

function updateLibraryJob(job) {
  if (libraryJob?.id !== job.id) return;
  if (job.state === "downloading") libraryJob = {...libraryJob,state:job.state,done:job.done,total:job.total};
  else {
    const retryAt = Date.now()+(job.state==="paused" ? 1500 : 45000);
    libraryProblem = ["space","error","paused"].includes(job.state) ? {...job,retryAt} : null;
    // Um jogo com defeito espera a vez dele; os outros continuam.
    if (libraryProblem && job.state !== "space") libraryFailures.set(libraryKey(job.id),retryAt);
    libraryJob = null;
    if (libraryOwner && job.state === "space") notify(librarySpaceMessage(job.missing));
    else if (job.message && libraryOwner) notify(job.message);
    if (job.state === "paused") setTimeout(runLibraryQueue,1600);
    else scheduleLibrarySync();
    runLibraryQueue();
  }
  renderLibraryIfOpen();
}

function receiveLibrary(data) {
  if (data.type === "libraryState") {
    const first = !libraryState.enabled;
    const spaceChanged = data.livre !== libraryState.livre;
    libraryState = data;
    libraryLocalIds = new Set((data.local ?? []).map(libraryKey));
    libraryOwnedIds = new Set((data.baixados ?? []).map(libraryKey));
    if (spaceChanged && libraryProblem?.state === "space") libraryProblem = null;
    libraryProfileChanged();
    if (first) scheduleLibrarySync();
    renderLibraryIfOpen();
  } else if (data.type === "librarySyncResult") acceptLibrarySync(data);
  else if (data.type === "libraryJob") updateLibraryJob(data);
  else if (data.type === "libraryTemResult") {
    for (const state of Object.values(libraryOther)) {
      if (state.request !== data.request) continue;
      state.request = 0;
      state.games = Array.isArray(data.answer?.jogos) ? new Set(data.answer.jogos.map(libraryKey)) : state.games;
    }
    renderLibraryIfOpen();
  }
}

function renderLibraryIfOpen() {
  const panel = trail.at(-1);
  if (panel && (panel.kind.startsWith("library") || panel.kind==="card" || panel.kind==="center")) renderPanel();
}

setInterval(()=>{
  syncLibrary();
  runLibraryQueue();
},30000);
document.addEventListener("visibilitychange",()=>{
  if (document.hidden) libraryOnline = false;
  else scheduleLibrarySync();
});

function openLibraryDevice(device) {
  if (device !== "xbox" && !libraryOther[device]?.request) {
    const request = ++librarySequence;
    libraryOther[device] = {...libraryOther[device],request};
    post("libraryTem",{request,aparelho:device});
  }
  showPanel("libraryDevice",device);
  scheduleLibrarySync();
}

function librarySelectedGames(data) {
  const games = libraryGames();
  if (data.group === "console") return games.filter(game=>game.console===data.name);
  if (data.group === "franquia") return games.filter(game=>game.franchises.includes(data.name));
  return games;
}

function openLibraryCard(game, device) {
  const id = libraryId(game);
  const existing = device === "xbox" && findGame(local=>libraryKey(local.libraryId)===libraryKey(id));
  if (existing) return openCard(existing);
  openCard({name:game.titulo, system:libraryConsole(game.console), core:"", key:"biblioteca|"+id,
    libraryId:id, libraryRemote:true, libraryDevice:device, tags:[]});
}

function libraryCardActions(game, button) {
  if (!libraryScreen() || game.native || game.storeGame || game.original) return;
  const id = game.libraryId;
  if (!game.libraryRemote) {
    if (game.libraryOwned || libraryOwnedIds.has(libraryKey(id)))
      button("more","Tirar daqui",()=>showPanel("libraryRemoveConfirm",{id,name:game.name,device:"xbox"}));
    else button("more","Tirar daqui",()=>notify(libraryOriginal));
    return;
  }
  const device = game.libraryDevice;
  const installed = device === "xbox" ? libraryLocalIds.has(libraryKey(id)) : libraryOther[device]?.games?.has(libraryKey(id));
  const wanted = libraryRules(device)["jogo:"+id]?.valor;
  if (installed && device === "xbox" && !libraryOwnedIds.has(libraryKey(id))) {
    button("more","Tirar daqui",()=>notify(libraryOriginal));
  } else if (installed || wanted) {
    button("more",device === "xbox" ? (installed ? "Tirar daqui" : "Cancelar download") : "Tirar do aparelho",
      ()=>showPanel("libraryRemoveConfirm",{id,name:game.name,device,installed}));
  } else button("cloudSave","Baixar",()=>{
    changeLibraryRule(device,"jogo:"+id,true);
    notify(device === "xbox" ? "Jogo na fila de downloads." : "Jogo marcado para baixar no "+libraryDevices[device]+".");
  });
}

/** O servidor manda o QR Code pronto. Só entra na tela se for mesmo uma imagem embutida. */
function libraryAddGames() {
  const link = libraryServer?.adicionar;
  return typeof link?.qr === "string" && link.qr.startsWith("data:image/svg+xml;base64,") ? link : null;
}

function renderLibraryPanel(kind, data, ui, state) {
  const {title,text,add,hero} = ui;
  if (kind === "library") {
    title(libraryTitle);
    if (!libraryOnline) text(libraryError || libraryOffline);
    for (const device of libraryDeviceIds) add(libraryDevices[device],()=>openLibraryDevice(device));
    if (libraryAddGames()) add("Adicionar jogos",()=>showPanel("libraryAdd"));
    add("Lixeira",()=>showPanel("libraryTrash"));
  } else if (kind === "libraryAdd") {
    title("Adicionar jogos");
    hero(libraryAddGames().qr);
    text("Aponte a câmera do celular e escolha os arquivos.");
    text("Os jogos aparecem aqui quando o envio terminar.");
    add("Voltar",popPanel);
  } else if (kind === "libraryDevice") {
    const device = data, local = device === "xbox";
    const stats = local ? libraryState : libraryServer?.aparelhos.find(item=>item.id===device);
    const rules = libraryRules(device);
    title(libraryDevices[device],stats?.livre == null ? "Espaço desconhecido" : libraryBytes(stats.livre)+" livres");
    if (!libraryOnline) text(libraryError || libraryOffline);
    if (local && !libraryState.ssd) text("Conecte o SSD para baixar jogos.");
    const marked = rule=>rules[rule]?.valor ? "Ligado" : "Desligado";
    add("Manter tudo",()=>rules.tudo?.valor ? changeLibraryRule(device,"tudo",false) :
      showPanel("libraryAllConfirm",device),marked("tudo"));
    add("Favoritos",()=>changeLibraryRule(device,"favoritos",!rules.favoritos?.valor),marked("favoritos"));
    add("Consoles",()=>showPanel("libraryGroups",{device,group:"console"}));
    add("Franquias",()=>showPanel("libraryGroups",{device,group:"franquia"}));
    if (local) add("Fila de downloads",()=>showPanel("libraryQueue"),libraryQueue().length+" jogos");
    else if (libraryOther[device]?.games) text(libraryOther[device].games.size+" jogos no aparelho.");
    add("Lixeira",()=>showPanel("libraryTrash"));
  } else if (kind === "libraryAllConfirm") {
    const current = data === "xbox" ? libraryState : libraryServer?.aparelhos.find(item=>item.id===data);
    const games = resolveLibraryGames(libraryGames(), {tudo:{valor:true,at:0}, ...Object.fromEntries(
      Object.entries(libraryRules(data)).filter(([key])=>key.startsWith("jogo:")))});
    const installed = data === "xbox" ? libraryLocalIds : libraryOther[data]?.games;
    const needed = games.filter(game=>!installed?.has(libraryKey(libraryId(game))));
    title("Manter tudo",libraryDevices[data]);
    text(libraryOnline ? libraryBytes(librarySize(needed))+" para baixar." : "Tamanho da biblioteca indisponível.");
    text(current?.livre == null ? "Espaço livre desconhecido." : libraryBytes(current.livre)+" livres.");
    if (libraryOnline) add("Ligar Manter tudo",()=>{changeLibraryRule(data,"tudo",true);popPanel();});
    add("Voltar",popPanel);
  } else if (kind === "libraryGroups") {
    const console = data.group === "console";
    title(console ? "Consoles" : "Franquias",libraryDevices[data.device]);
    const games = libraryGames(), groups = new Map();
    for (const game of games) for (const name of console ? [game.console] : game.franchises) {
      const group = groups.get(name) ?? [];
      group.push(game);
      groups.set(name,group);
    }
    for (const [name,items] of [...groups].sort(([a],[b])=>(console?libraryConsole(a):a).localeCompare(console?libraryConsole(b):b,"pt-BR")))
      add(console ? libraryConsole(name) : name,()=>showPanel("libraryGroup",{...data,name}),
        libraryBytes(librarySize(resolveLibraryGames(items,{tudo:{valor:true,at:0}}))));
  } else if (kind === "libraryGroup") {
    const rule = data.group+":"+data.name, active = libraryRules(data.device)[rule]?.valor;
    title(data.group === "console" ? libraryConsole(data.name) : data.name,libraryDevices[data.device]);
    add(active ? "Desligar regra" : "Ligar regra",()=>changeLibraryRule(data.device,rule,!active));
    add("Ver jogos",()=>showPanel("libraryGames",data),librarySelectedGames(data).length+" jogos");
  } else if (kind === "libraryGames" || kind === "libraryQueue") {
    const queue = kind === "libraryQueue";
    const games = queue ? libraryQueue() : librarySelectedGames(data);
    title(queue ? "Fila de downloads" : "Jogos",games.length+" jogos");
    if (queue && libraryJob?.type === "libraryDownload" && libraryJob.total)
      text(libraryBytes(libraryJob.done)+" de "+libraryBytes(libraryJob.total)+" baixados.");
    if (queue && libraryProblem?.state === "space") text(librarySpaceMessage(libraryProblem.missing));
    else if (queue && libraryProblem?.message) text(libraryProblem.message);
    if (queue && !libraryOnline) text("A fila continua quando a biblioteca voltar.");
    const start = Math.floor(Math.min(state.index,Math.max(0,games.length-1))/6)*6;
    ui.actions.length = start;
    for (const game of games.slice(start,start+6))
      add(game.titulo,()=>openLibraryCard(game,queue?"xbox":data.device),libraryBytes(game.bytes));
    ui.actions.length = games.length;
  } else if (kind === "libraryRemoveConfirm") {
    const local = data.device === "xbox";
    title(local?"Tirar daqui":"Tirar do aparelho",data.name);
    text(local ? libraryRemoveNotice : "O jogo continua no servidor e os saves ficam guardados no aparelho.");
    add("Voltar",popPanel);
    add("Tirar",()=>{
      changeLibraryRule(data.device,"jogo:"+data.id,false);
      popPanel();
    });
  } else if (kind === "libraryTrash") {
    title("Lixeira");
    for (const item of libraryServer?.lixeira ?? []) {
      const until = new Date(item.some).toLocaleDateString("pt-BR");
      add(item.arquivo,()=>showPanel("libraryRestore",item),libraryBytes(item.bytes)+" · Até "+until);
    }
  } else if (kind === "libraryRestore") {
    title("Restaurar jogo",data.arquivo);
    add("Restaurar",()=>{
      if (!libraryOnline) return notify("Conecte-se à biblioteca para restaurar o jogo.");
      libraryActions.push({tipo:"restaurar",id:data.id});
      scheduleLibrarySync();
      popPanel();
    });
    add("Voltar",popPanel);
  }
}
