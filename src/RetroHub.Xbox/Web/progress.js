"use strict";
// Tempo de jogo, nota e andamento iguais em todos os aparelhos. Viaja junto com os favoritos.
const PROGRESS_FIELDS = ["stage","rating"], MAX_PROGRESS_GAMES = 500;
let sentProgress = null;

/** Cada instalação soma o próprio tempo: o servidor nunca conta a mesma partida duas vezes. */
function progressDevice() {
  const known = readValue("progress-device", null);
  if (known) return known;
  const id = "xbox-" + crypto.randomUUID().slice(0,18);
  remember("progress-device", id);
  return id;
}
const markValue = (field, value) => field === "stage" ? (value && value !== "Sem marca" ? value : null) : value || 0;
/** Sem registro ainda: o que já estava marcado entra com a data mais antiga possível. */
function readProgressSync() {
  const saved = readValue(scoped("progress-sync"), null);
  if (saved?.pending && saved.counted && saved.others) return saved;
  const pending = {};
  for (const [key, record] of Object.entries(records)) for (const field of PROGRESS_FIELDS) {
    const game = markValue(field, record[field]) && gameByKey(key);
    if (game) (pending[favoriteRef(game)] ??= {})[field] = {value:record[field], at:1};
  }
  return {pending, counted:{}, others:{}};
}
function noteProgress(game, patch) {
  const fields = PROGRESS_FIELDS.filter(field => field in patch);
  if (!fields.length) return;
  const sync = readProgressSync(), marks = sync.pending[favoriteRef(game)] ??= {};
  for (const field of fields) marks[field] = {value:markValue(field, patch[field]), at:Date.now()};
  remember(scoped("progress-sync"), sync);
  scheduleFavorites();
}
/** Segundos jogados neste Xbox, por jogo. */
function secondsHere() {
  const totals = {};
  for (const {key, duration} of sessions) if (duration) totals[key] = (totals[key] || 0) + duration;
  const seconds = {};
  for (const [key, ms] of Object.entries(totals)) {
    const game = gameByKey(key);
    if (game) seconds[favoriteRef(game)] = (seconds[favoriteRef(game)] || 0) + Math.round(ms / 1000);
  }
  return seconds;
}
const playedMs = game => ((secondsHere()[favoriteRef(game)] || 0) + (readProgressSync().others[game.key] || 0)) * 1000;

const achievementsOf = game => readProgressSync().achievements?.[game.key];

function progressToSend() {
  const {pending, counted} = readProgressSync();
  const played = Object.entries(secondsHere()).filter(([ref, seconds]) => counted[ref] !== seconds).slice(0,MAX_PROGRESS_GAMES);
  const marks = Object.entries(pending).slice(0,MAX_PROGRESS_GAMES);
  sentProgress = {played, marks};
  return {device:progressDevice(), played:Object.fromEntries(played), marks:marks.map(([game, mark]) => ({game, ...mark}))};
}
function receiveProgress(answer) {
  const sent = sentProgress;
  sentProgress = null;
  if (!sent || !Array.isArray(answer?.games)) return;
  const sync = readProgressSync();
  for (const [ref, seconds] of sent.played) sync.counted[ref] = seconds;
  for (const [ref, marks] of sent.marks) {
    // O que mudou aqui enquanto a resposta vinha continua na fila.
    for (const field of PROGRESS_FIELDS) if (marks[field] && sync.pending[ref]?.[field]?.at === marks[field].at) delete sync.pending[ref][field];
    if (sync.pending[ref] && !Object.keys(sync.pending[ref]).length) delete sync.pending[ref];
  }
  const byRef = new Map(answer.games.length ? everything().map(game => [favoriteRef(game), game]) : []);
  const before = JSON.stringify([sync.others, sync.achievements]);
  sync.others = {};
  sync.achievements = {};
  let changed = false;
  for (const {id, files, others, achievements, ...marks} of answer.games) {
    const game = [id, ...files].map(ref => byRef.get(ref)).find(Boolean);
    if (!game) continue;
    if (others) sync.others[game.key] = others;
    if (achievements) sync.achievements[game.key] = achievements;
    for (const field of PROGRESS_FIELDS) {
      if (!marks[field] || [id, ...files].some(ref => sync.pending[ref]?.[field])) continue;
      const record = entryFor(game), value = marks[field].value;
      if (markValue(field, record[field]) === value) continue;
      records[game.key] = {...record, [field]:value ?? "Sem marca"};
      changed = true;
    }
  }
  remember(scoped("progress-sync"), sync);
  if (changed) remember(scoped("records"), records);
  if (trail.at(-1)?.kind === "card" && (changed || before !== JSON.stringify([sync.others, sync.achievements]))) renderPanel();
}
