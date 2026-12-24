"use strict";

// The native launcher can acknowledge a request before or after activation.
// Only the player's answer establishes that the game actually ran.
let pendingLaunch = null;
// About 120 bytes each, so years of play fit beside the other profiles.
const maxSessions = 3000;
const resultLabels = {
  attempt:"Tentativa de abertura", accepted:"Chamada aceita pelo Xbox",
  returned:"Retorno sem confirmação", confirmed:"Partida confirmada",
  tested:"Teste registrado", failed:"Falha na abertura"
};

function partyContext() {
  return selectedProfile() || trail.some(item => item.kind === "party" || item.kind === "score");
}
// O app só avisa que separou quando as pastas de cada pessoa responderam no SSD.
let guestSaves = false;
const separates = game => guestSaves && game.core !== "xbsx2";
const player = party => party ? "Festa" : profile;
/** Os saves deste jogo na lista do SSD. Ela só tem os de Pedro e os compartilhados. */
function ownSave(game) {
  if (partyContext() || separates(game) && profile !== "Pedro") return undefined;
  return saved.find(entry => entry.game === game);
}
function saveNotice(game) {
  if (guestSaves && !game) return "Saves de cada pessoa, menos no PlayStation 2";
  if (guestSaves) return separates(game) ? "Saves de " + player(partyContext()) : "Saves compartilhados";
  return partyContext() ? "Festa · Saves pessoais protegidos" : "Saves compartilhados";
}

function launchGame(game, doctor=false) {
  if (!playerChosen || !ready || pendingLaunch) return;
  if (game.storeGame) return showPanel("xboxOnly",game);
  if (game.native) return showPanel("switchOnly",game);
  if (partyContext() && !separates(game)) return showPanel("sharedSaves",game);
  dispatch(game,partyContext() ? {party:true} : {doctor});
}
// Emulators have one save folder. Only an explicit answer may expose it to guests.
function launchWithSharedSaves(game) {
  if (!playerChosen || !ready || pendingLaunch) return;
  dispatch(game,{party:true});
}
function dispatch(game,options) {
  if (game.storeGame || game.native) return launchGame(game);
  sound("open");
  const owner = player(options.party);
  notify(separates(game) ? "Saves de " + owner : "Saves compartilhados");
  const request = {id:game.id,key:game.key,profile,...options,start:Date.now(),attempt:crypto.randomUUID()};
  pendingLaunch = request;
  recordDispatch(request,"attempt");
  // Pedro é o dono da pasta padrão do emulador.
  post("launch", {id:game.id,attempt:request.attempt,player:separates(game) && owner !== "Pedro" ? owner : ""});
}

function recordDispatch(request,outcome,failure) {
  remember("pending-launch",pendingLaunch);
  // A shared session belongs to nobody's history.
  if (request.party) return;
  const prior = records[request.key] || {};
  records[request.key] = {...doctorRecord(prior,failure ?? prior.failure,Date.now()),outcome,
    attemptedAt:request.start,acceptedAt:request.acceptedAt,returnedAt:request.returnedAt};
  remember(scoped("records"),records);
  if (trail.at(-1)?.kind === "report") renderPanel();
}

function abandonLaunch() {
  pendingLaunch = null;
  remember("pending-launch",null);
}

// A frozen emulator may never acknowledge. The answer normally lands within
// milliseconds of the return, so a short wait keeps the result question.
function launchUnanswered() {
  const {acceptedAt,returnedAt} = pendingLaunch;
  return !acceptedAt && !!returnedAt && Date.now() - returnedAt > 1500;
}

function dispatchResult(data) {
  const request = pendingLaunch;
  if (!request || request.profile !== profile || data.attempt !== request.attempt || data.id !== request.id) return;
  if (data.type === "launchFailed") {
    pendingLaunch = null;
    recordDispatch(request,"failed",data.message);
    const game = gameByKey(request.key);
    if (game) showPanel("failed",{game,message:data.message,request});
    else notify(data.message);
    return;
  }
  if (data.type === "launched" && !request.acceptedAt) {
    request.acceptedAt = Date.now();
    recordDispatch(request,"accepted");
    notify("Chamada aceita pelo Xbox · Partida ainda não confirmada");
  }
  if (data.type === "select") request.returnedAt ??= Date.now();
  promptOnReturn(request);
}

function launchActivity(active) {
  const request = pendingLaunch;
  if (!request) return;
  if (!active) {
    request.awayAt ??= Date.now();
    remember("pending-launch",request);
  } else if (request.awayAt) {
    request.returnedAt ??= Date.now();
    promptOnReturn(request);
  }
}

function promptOnReturn(request) {
  if (!request.acceptedAt || !request.returnedAt) return;
  pendingLaunch = null;
  recordDispatch(request,"returned");
  const game = gameByKey(request.key);
  if (!game || profile !== request.profile || selectedProfile() || request.party) return;
  notify("");
  askResult(game,request);
}

// The question outlives Bloom until the player answers or dismisses it.
function askResult(game,request) {
  remember("pending-result",request);
  showPanel("outcome",{game,request});
}
function dismissResult() {
  remember("pending-result",null);
}
function resumeQuestion() {
  const request = readValue("pending-result",null);
  if (!request || request.profile !== profile || selectedProfile()) return;
  const game = gameByKey(request.key);
  if (game) askResult(game,request);
}

// A fresh launch still asks for a player. A matching callback can recover
// an acknowledged dispatch after WebView termination, even if IDs changed.
function recoverLaunch(attempt) {
  const request = readValue("pending-launch",null);
  if (!attempt || request?.attempt !== attempt || !request.acceptedAt ||
      request.profile !== profile || selectedProfile()) return false;
  const game = gameByKey(request.key);
  if (!game) return false;
  playerChosen = true;
  selectGame((game.original ?? game).id);
  changePage(1);
  draw();
  if (request.doctor) showPanel("report",game,1);
  request.returnedAt = Date.now();
  promptOnReturn(request);
  return true;
}

function recordResult({game,request},result) {
  const success = result === "Funciona";
  const played = success && !request.doctor;
  const prior = entryFor(game);
  const report = {...prior, tested:result, testedAt:Date.now(), failure:null,
    issue:success ? null : result, outcome:played ? "confirmed" : "tested"};
  if (played) {
    report.confirmed = (prior.confirmed || 0) + 1;
    const {key,attempt,awayAt,returnedAt} = request;
    const session = {key,attempt,start:awayAt || request.start};
    const elapsed = returnedAt - awayAt;
    if (elapsed > 0 && elapsed < 12*3600000) session.duration = elapsed;
    sessions = [session,...sessions].slice(0,maxSessions);
    remember(scoped("sessions"), sessions);
    recent = [game,...recent.filter(g=>g!==game)].slice(0,20);
    saveKeys("recent",recent);
    if (page === 0) { shelf = recent; cursor = 0; }
    draw();
  }
  records[game.key] = report;
  remember(scoped("records"),records);
  popPanel();
}
