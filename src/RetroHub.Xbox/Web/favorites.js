"use strict";
// Favoritos e ícones de perfil iguais em todos os aparelhos. A Festa guarda tudo; este arquivo guarda o que ainda não foi enviado.
const FAVORITES_EVERY = 60000;
let sentFavorites = null, favoritesTimer;

function favoriteRef(game) {
  if (game.native) return "switch-" + game.native.titleId;
  if (game.storeGame) return game.storeGame.id;
  return game.system + "|" + game.key.split(/[\\/|]/).pop().replace(/\.[^.]+$/,"");
}
/** Sem registro ainda: a primeira vez soma os favoritos daqui aos dos outros, com a data mais antiga possível. */
function readFavoriteSync() {
  const saved = readValue(scoped("favorite-sync"), null);
  if (saved?.pending && Array.isArray(saved.unknown)) return saved;
  return {pending:Object.fromEntries(favorites.map(game => [favoriteRef(game), {value:true, at:1}])), unknown:[]};
}
function noteFavorite(game, value) {
  const sync = readFavoriteSync();
  sync.pending[favoriteRef(game)] = {value, at:Date.now()};
  remember(scoped("favorite-sync"), sync);
  scheduleFavorites();
}
function scheduleFavorites() {
  clearTimeout(favoritesTimer);
  favoritesTimer = setTimeout(sendFavorites, 800);
}
const avatarKey = name => name === profiles[0] ? "avatar" : name + ":avatar";
/** O número só vale para o pacote deste SSD: entre aparelhos vai o nome do ícone. */
function noteAvatar(name) {
  remember("avatar-at", {...readValue("avatar-at", {}), [name]:Date.now()});
  scheduleFavorites();
}
function avatarsToSend() {
  const changed = readValue("avatar-at", {});
  // Um ícone escolhido antes da sincronização entra com a data mais antiga possível.
  return Object.fromEntries(profiles.filter(name => name !== "Festa").flatMap(name => {
    const id = readValue(avatarKey(name), 0), found = avatarList.find(a => a.id === id && a.name);
    return found ? [[name, {name:found.name, at:changed[name] ?? 1}]] : [];
  }));
}
function receiveAvatars(sent, answer) {
  const changed = readValue("avatar-at", {});
  for (const [name, {name:label, at}] of Object.entries(answer ?? {})) {
    const found = avatarList.find(a => a.name === label);
    // Quem trocou aqui enquanto a resposta vinha fica como está.
    if (!profiles.includes(name) || !found || !Number.isSafeInteger(at) || (changed[name] ?? 1) !== (sent[name]?.at ?? 1)) continue;
    changed[name] = at;
    remember(avatarKey(name), found.id);
  }
  remember("avatar-at", changed);
  if (avatars.hidden) loadAvatar(hasPack);
}
function sendFavorites() {
  if (document.hidden || !playerChosen || selectedProfile() || !party.url || sentFavorites) return;
  const {pending} = readFavoriteSync();
  const avatarsNow = avatarsToSend();
  sentFavorites = {profile, pending, avatars:avatarsNow};
  const changes = Object.entries(pending).map(([game, change]) => ({game, ...change}));
  post("favorites", {body:JSON.stringify({profile, changes, avatars:avatarsNow})});
}
setInterval(sendFavorites, FAVORITES_EVERY);

/** Junta a resposta com o que mudou aqui enquanto ela vinha. */
function mergeFavorites(local, sync, sent, answer) {
  const pending = Object.fromEntries(Object.entries(sync.pending).filter(([ref, change]) => change.at !== sent[ref]?.at));
  const unknown = [...new Set([...sync.unknown, ...answer.unknown])];
  const wanted = answer.favorites.map(({id, files}) => [id, ...files]);
  const keep = local.filter(ref => pending[ref]?.value ?? (unknown.includes(ref) || wanted.some(refs => refs.includes(ref))));
  const add = wanted.filter(refs => !refs.some(ref => keep.includes(ref) || pending[ref]?.value === false));
  return {keep, add, sync:{pending, unknown}};
}
function receiveFavorites(answer) {
  const sent = sentFavorites;
  sentFavorites = null;
  if (!sent || !Array.isArray(answer?.favorites) || !Array.isArray(answer.unknown) || sent.profile !== profile) return;
  receiveAvatars(sent.avatars, answer.avatars);
  const merged = mergeFavorites(favorites.map(favoriteRef), readFavoriteSync(), sent.pending, answer);
  remember(scoped("favorite-sync"), merged.sync);
  const keep = favorites.filter(game => merged.keep.includes(favoriteRef(game)));
  if (!merged.add.length && keep.length === favorites.length) return;
  const byRef = new Map(merged.add.length ? everything().map(game => [favoriteRef(game), game]) : []);
  const added = merged.add.map(refs => refs.map(ref => byRef.get(ref)).find(Boolean)).filter(Boolean);
  if (added.length || keep.length !== favorites.length) replaceFavorites([...added, ...keep]);
}
