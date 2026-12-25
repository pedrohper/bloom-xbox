"use strict";

// Pedro keeps the original WebView storage keys on upgrade.
const profiles = ["Pedro", "Ronaldo", "Gustavo", "Festa"];
function readValue(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
let profile = profiles.includes(readValue("active-profile")) ? readValue("active-profile") : profiles[0];
const scoped = key => profile === profiles[0] ? key : profile + ":" + key;
function remember(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { notify("Sem espaço para gravar. Ajustes válidos nesta sessão."); }
}
const fold = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const panel = () => document.querySelector("#plus");
let trail = [], records = {}, sessions = [], idle, slide, query = "";
let styles = {}, party = {}, capacity = "";
function pollPanel() {
  if (!document.hidden && party.url && ["score","network"].includes(trail.at(-1)?.kind)) post("party");
}
setInterval(pollPanel,5000);
const currentGame = () => page === 1 ? games()[gameIndex] : shelf[cursor];
const entryFor = g => records[g.key] ?? {};
const selectedProfile = () => profile === "Festa";
const musicChoices = ["Automática","Desligada","SSD"];
function refreshProfile() {
  records = readValue(scoped("records"), {});
  sessions = readValue(scoped("sessions"), []);
  setTimeout(sendFavorites);
  libraryProfileChanged();
  prefs = readPrefs();
  const savedStyle = playerChosen ? readValue(scoped("style"), {}) : {};
  styles = typeof savedStyle === "object" && !Array.isArray(savedStyle) ? savedStyle : {};
  if (styles.music === "Ligada") styles.music = "SSD";
  if (!musicChoices.includes(styles.music)) styles.music = "Automática";
  for (const k of ["accent","background","contrast","size"]) root.dataset[k] = styles[k] || "";
  photo.alt = profile;
  photo.parentElement.title = profile;
  applyPrefs();
}
function profileAvatar(name) {
  if (name === "Festa") return "party";
  const id = Number(readValue(name==="Pedro"?"avatar":name+":avatar",profiles.indexOf(name)));
  return hasPack && Number.isInteger(id) && id>=0 && id<=999 ? id : 0;
}
function switchProfile(name) {
  playerChosen = true;
  abandonLaunch();
  profile = name;
  remember("active-profile", name);
  const map = new Map(everything().map(g=>[g.key,g]));
  const load = k => readKeys(k).map(key=>map.get(key)).filter(Boolean);
  recent = load("recent");
  favorites = load("favorites");
  loadAvatar(hasPack);
  refreshProfile();
  ambient(true);
  resetIdle();
  subset = null;
  positions.fill(0);
  changePage(0);
  cursor = 0;
  closePanel();
  draw();
  if (!all.length) notify(hintText("Conecte o SSD e pressione A para reler."),true);
  else if (selectedProfile()) showPanel("party");
  else notify(profile + " · " + saveNotice());
  if (all.length) resumeQuestion();
  if (!readValue("guideSeen",false)) openGuide();
}
function closePanel() {
  trail = [];
  panel().hidden = true;
  panel().replaceChildren();
}
function showPanel(kind, data, index=0) {
  // Personal memories stay out of the shared TV session.
  if (selectedProfile() && ["calendar","day","bests","history","medals","album"].includes(kind)) kind = "party";
  trail.push({kind,data,index});
  pollPanel();
  renderPanel();
}
function popPanel() {
  if (trail.pop()?.kind === "outcome") dismissResult();
  if (trail.length) renderPanel();
  else closePanel();
}
function openCard(game) {
  if (game) showPanel("card",game);
}
function setStyle(k,v) {
  styles[k]=v;
  remember(scoped("style"),styles);
  refreshProfile();
  renderPanel();
}
function updateRecord(game, patch) {
  records[game.key] = {...entryFor(game),...patch};
  remember(scoped("records"),records);
  noteProgress(game,patch);
  renderPanel();
}
const pickOne = values => values[Math.floor(Math.random()*values.length)];
const genreOf = g => g.tags[1] || g.genre || "Outros";
const dateOf = t => new Date(t).toLocaleDateString("pt-BR");
function lengthOf(ms) {
  const minutes = Math.round(ms/60000), hours = Math.floor(minutes/60);
  return hours ? hours + " h" + (minutes%60 ? " " + minutes%60 + " min" : "") : minutes + " min";
}
const confirmedSessions = () => sessions.filter(s=>s?.attempt);
const matches = n => n===0 ? "sem partidas" : n===1 ? "1 partida" : n + " partidas";
const longDay = t => new Date(t).toLocaleDateString("pt-BR",{day:"numeric",month:"long"});
const gameByKey = key => findGame(g=>g.key===key);
// Days move one by one; weeks move vertically and never leave the month.
function calendarMove(index,count,key) {
  const next = index + ({left:-1,right:1,up:-7,down:7}[key] || 0);
  return next>=0 && next<count ? next : index;
}
function turnMonth(state,step) {
  const now = new Date(), from = new Date(state.month ?? now);
  const target = new Date(from.getFullYear(),from.getMonth()+step,1);
  if (target > now) return;
  state.month = target.getTime();
  state.index = 0;
}
function yearSummary(list,year) {
  const yearly = list.filter(s=>new Date(s.start).getFullYear()===year);
  const counts = new Map();
  for (const s of yearly) counts.set(s.key,(counts.get(s.key)||0)+1);
  return {total:yearly.length,distinct:counts.size,minutes:lengthOf(yearly.reduce((v,s)=>v+(s.duration||0),0)),
    ranking:[...counts].sort((a,b)=>b[1]-a[1])};
}
function quickSearch(scope) {
  query = "";
  sound("open");
  showPanel("keyboard", {quick:true, scope:scope?.length && scope !== all ? scope : null});
}
function filteredGames(filter) {
  const needle = fold(filter.query || "");
  // Originals come first; a typed search also reaches the mods.
  return (filter.scope || (needle ? everything() : all)).filter(g=>(!needle || needle.split(" ").every(t=>(g.search+" "+fold(g.system||"")).includes(t))) &&
    (!filter.system || g.system===filter.system) && (!filter.genre || genreOf(g)===filter.genre)
    && (!filter.players || g.tags[0]>=filter.players));
}
// Xbox remaps shipped on the SSD, not the default Wiimote bindings.
function galaxyControls(game) {
  if (!/^(nintendo )?wii$/.test(fold(game.system || "")) ||
      !/^super mario galaxy( 2)?$/.test(fold(displayTitle(game.name)))) return null;
  return ["X ou RB  ·  Girar (sacudir)", "A  ·  Pular", "B ou LT  ·  Agachar",
    "RT  ·  Atirar estrelas", "Analógico direito  ·  Mover o ponteiro",
    "Analógico esquerdo  ·  Andar", "Y ou LB  ·  Câmera", "Menu  ·  Pausar"];
}
const padOrder=[["lt"],["lb"],["rb"],["rt"],["x"],["y"],["a"],["b"],["view"],["menu"],["left","←"],["right","→"],["up","↑"],["down","↓"]];
// Ícone, cor e explicação de cada ajuste. A explicação aparece ao lado da linha em foco.
const settingsViews=["center","style","audio","network"];
const settingLooks={
  "Perfis e avatar":["people","#388afa","Troque quem está jogando ou o seu avatar. Os ajustes ficam em cada perfil."],
  "Aparência":["palette","#9772ff","Tema, cores, fundo, tamanho do texto e animações."],
  "Som e música":["gMusic","#eb5999","Sons da interface e a música que toca em cada tela."],
  "Sistema e SSD":["drive","#ffa917","Jogos encontrados, saves conferidos e descanso de tela."],
  "Bloom Doctor":["warning","#ff5766","Veja os jogos que não abriram bem e teste de novo."],
  "Conquistas e retomada":["trophy","#ffa917","Como ligar as conquistas e voltar de onde você parou."],
  "Primeiros passos":["help","#1fae9f","Reveja a apresentação do Bloom."],
  "Tema":["moon","#9772ff","Automático fica claro das 7h às 21h e escuro à noite."],
  "Destaque":["palette","#1fae9f","A cor que marca o que está selecionado."],
  "Fundo":["picture","#388afa","Minha foto usa wallpaper.jpg da pasta BloomAvatars."],
  "Contraste":["contrast","#ffa917","Cores mais fortes para ler de longe."],
  "Zoom do texto":["text","#388afa","Aumenta os textos menores."],
  "Animações":["wind","#1fae9f","Desligue para reduzir o movimento na tela."],
  "Sons da interface":["speaker","#388afa","Toques ao navegar e escolher."],
  "Música ambiente":["gMusic","#eb5999","Automática muda com a tela e a hora do dia. SSD toca music.wav de BloomAvatars."],
  "Descanso de tela":["moon","#9772ff","Mostra as capas quando o controle fica parado."],
  "Reler SSD":["swap","#1fae9f","Procure de novo depois de copiar jogos para o SSD."],
  "Diagnóstico do Xbox":["chip","#388afa","Informações do console para achar um problema."],
  "Detalhes":["info","#388afa"],
  "Favoritar":["starOutline","#ffa917"],
  "Tirar dos favoritos":["star","#ffa917"],
  "Tirar dos recentes":["clock","#ff5766"],
  "Ajustes":["gear","#9772ff"]
};
const switchedOn=["Ativadas","Ativados","Alto","Grande"], switchedOff=["Reduzidas","Desativados","Padrão"];
// Fazem a ação na hora, sem abrir outra tela.
const actsHere=["Favoritar","Tirar dos favoritos","Tirar dos recentes","Reler SSD"];
function settingGlyph(name) {
  const [drawing,color]=settingLooks[name] ?? ["library","#ffa917"];
  const svg=glyph(drawing);
  svg.style.color=color;
  return svg;
}
/** Veste a linha de um ajuste: ícone, interruptor ou valor com setas. */
function dressSetting(item,{name,action,sub}) {
  item.prepend(settingGlyph(name));
  const value=item.querySelector("small");
  const on=switchedOn.includes(sub);
  if(value && (on || switchedOff.includes(sub))) {
    item.setAttribute("role","switch");
    item.setAttribute("aria-checked",String(on));
    value.replaceWith(Object.assign(document.createElement("i"),{className:"switch"}));
  } else if(action.length)item.classList.add("choice");
  else if(!value && !actsHere.includes(name))item.append(label("small","›"));
  if(name==="Destaque")value.prepend(Object.assign(document.createElement("i"),{className:"swatch"}));
}
function renderPanel() {
  const state=trail.at(-1), {kind,data}=state;
  const host=panel();
  host.hidden=false;
  host.dataset.view=kind;
  const head=label("div",""), side=label("div",""), list=label("div",""), foot=label("p","");
  head.className="plus-head"; side.className="plus-side"; list.className="plus-list";
  // A ficha se redesenha sozinha para não recarregar as fotos a cada passo.
  if(kind!=="card")host.replaceChildren(head,side,list,foot);
  const actions=[];
  const add=(name,action,sub="",art="")=>actions.push({name,action,sub,art});
  const title=(name,note="")=>head.append(label("h2",name),hint(label("small",""),note));
  const text=(value)=>side.append(label("p",value));
  const tip=(value)=>side.append(hint(label("p",""),value));
  const hero=(src)=>{const img=artwork(src);img.onerror=()=>img.remove();side.append(img);};
  const cover=g=>coverUrl(g);
  const gameRow=(g,note=g.system)=>actions.push({
    name:g.name, action:()=>launchGame(g), game:g, sub:note, art:cover(g)
  });
  const goto=(name,key,sub="")=>add(name,()=>showPanel(key),sub);
  const cycle=(name,values,current,save)=>add(name,d=>save(values[(values.indexOf(current)+d+values.length)%values.length]),current===0?"Sem nota":String(current||"Todos"));
  const setting=settingsViews.includes(kind) || kind==="quick";
  let width=1, size=setting?8:6, footer;
  footer="↑ ↓  Escolher       A  Confirmar       B  Voltar";
  if(kind==="quick"){
    title(displayTitle(data.name),data.system);
    if(cover(data))hero(cover(data));
    add("Detalhes",()=>openCard(data));
    if(!partyContext())add(favorites.includes(data)?"Tirar dos favoritos":"Favoritar",()=>{closePanel();toggleFavorite(data);draw();});
    if(!partyContext() && recent.includes(data))add("Tirar dos recentes",()=>{
      recent.splice(recent.indexOf(data),1);
      saveKeys("recent",recent);
      cursor=Math.max(0,Math.min(cursor,shelf.length-1));
      closePanel();draw();notify("Removido dos recentes");
    },"Manter saves");
    goto("Ajustes","center");
  } else if (kind==="center") {
    title("Ajustes",profile);
    goto("Perfis e avatar","profiles",profile); goto("Aparência","style",themes[prefs.theme]);
    goto("Som e música","audio",styles.music); goto("Sistema e SSD","network",all.length.toLocaleString("pt-BR")+" jogos");
    if(libraryScreen())goto(libraryTitle,"library");
    goto("Bloom Doctor","doctor","Jogos com problema");
    if(!partyContext())goto("Conquistas e retomada","resume");
    add("Primeiros passos",openGuide);
  } else if (kind.startsWith("library")) {
    renderLibraryPanel(kind,data,{title,text,add,hero,actions},state);
  } else if (kind==="guide") {
    renderGuide(state,{title,side,list,add});
  } else if (kind==="xboxOnly") {
    xboxNotice(data,{title,text,add});
  } else if (kind==="profiles" || kind==="welcome") {
    if(kind==="welcome"){
      width=profiles.length;
      footer="← →   Escolher perfil　　A   Entrar";
    }
    title("Quem vai jogar?", "Favoritos e histórico individuais");
    text(guestSaves ? "O RetroArch guarda os saves por perfil. No PS2, os saves são compartilhados." : "Os saves dos emuladores são compartilhados neste Xbox.");
    for(const name of profiles) {
      add(name,()=>switchProfile(name),name===profile?"Em uso":name==="Festa"?"Multiplayer":"",icon(profileAvatar(name)));
    }
    if(kind==="profiles" && !selectedProfile())add("Editar meu avatar",()=>{closePanel();chooseAvatar("view");});
  } else if (kind==="style") {
    title("Aparência",profile);
    footer="← →  Alterar       A  Avançar       B  Voltar";
    const names=Object.values(themes);
    cycle("Tema",names,themes[prefs.theme],v=>setPref("theme",Object.keys(themes)[names.indexOf(v)]));
    for(const [k,name,opts] of [
      ["accent","Destaque",["Menta","Uva","Oceano","Coral"]],
      ["background","Fundo",["Original","16 bits","Arcade","Noite","Minha foto","Por jogo"]],
      ["contrast","Contraste",["Padrão","Alto"]],["size","Zoom do texto",["Padrão","Grande"]]
    ]) cycle(name,opts,styles[k]||opts[0],v=>setStyle(k,v));
    cycle("Animações",["Ativadas","Reduzidas"],prefs.motion?"Ativadas":"Reduzidas",v=>setPref("motion",v==="Ativadas"));
  } else if (kind==="pad") {
    title("Controles","Botões na tela");
    footer="← →  Alterar       A  Avançar       B  Voltar";
    const names=Object.values(padLabels);
    cycle("Botões na tela",names,padLabels[padChoice],v=>{
      const choice=Object.keys(padLabels)[names.indexOf(v)];
      remember("pad",choice);choosePad(choice);renderPanel();
    });
    add("Testar botões",()=>showPanel("padtest",{pressed:"",count:0}));
    tip("LB / RB Recentes e favoritos");tip("X Favoritar　 Y Buscar");
    tip("View Ficha　 Menu Ajustes");tip("LT / RT Mudar de página");
    text(padModel?"Em uso: "+padModel:"Automático segue o controle que você apertar.");
    text("Com adaptador, o Xbox vê um controle de Xbox. Nesse caso, escolha aqui.");
  } else if (kind==="padtest") {
    title("Testar botões","Cada botão acende ao apertar");
    footer="B  duas vezes para sair";
    for(const [key,name] of padOrder) {
      const item=padNames.xbox[key]?hint(label("div",""),padNames.xbox[key]):label("div",name);
      item.classList.toggle("lit",data.pressed===key);
      list.append(item);
    }
    text(data.count?data.count+(data.count===1?" toque":" toques"):"Aperte qualquer botão.");
    text("O analógico esquerdo acende as setas. O direito e os cliques não passam pelo Bloom.");
  } else if (kind==="audio") {
    title("Som e música",profile);
    footer="← →  Alterar       A  Avançar       B  Voltar";
    cycle("Sons da interface",["Ativados","Desativados"],prefs.sound?"Ativados":"Desativados",v=>setPref("sound",v==="Ativados"));
    cycle("Música ambiente",musicChoices,styles.music,v=>{setStyle("music",v);ambient();});
  } else if (kind==="filter") {
    title("Buscar e sortear","Ajuste com ← →");
    const found=filteredGames(data);
    text(found.length.toLocaleString("pt-BR")+" jogos");
    text("O sorteio usa todos os filtros ativos.");
    add("Nome do jogo",()=>{query=data.query||"";showPanel("keyboard",data);},data.query||"Digitar");
    for(const [key,name,opts] of [["system","Plataforma",systems.map(s=>s.name)],["genre","Gênero",[...new Set(all.map(genreOf))].sort()],["players","Mínimo de jogadores",[2,3,4,5,6,7,8]]])
      cycle(name,["",...opts],data[key]||"",v=>{data[key]=v;renderPanel();});
    add("Mostrar resultados",()=>{if(found.length)showPanel("results",found);},String(found.length));
    {const owned=found.filter(g=>!g.wanted);if(owned.length)add("Sortear jogo",()=>openCard(pickOne(owned)));}
  } else if(kind==="keyboard") {
    title("Buscar",query?query+"▏":"Jogo ou plataforma");
    const found=filteredGames({...data,query});
    if(data.scope) tip("Nesta lista · LB para buscar em todos");
    text(found.length?found.length.toLocaleString("pt-BR")+(found.length===1?" jogo":" jogos"):"Nenhum jogo. Apague uma letra com X.");
    for(const g of found.slice(0,4)){
      const row=label("div","");row.className="match";
      if(cover(g)){const img=artwork(cover(g));img.onerror=()=>img.remove();row.append(img);}
      row.append(label("strong",displayTitle(g.name)),label("small",g.system));side.append(row);
    }

    width=6;size=36;
    for(const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") add(ch,()=>{if(query.length<40)query+=ch;renderPanel();});
    footer="A  Digitar      X  Apagar      RB  Espaço      Y  Aplicar      B  Cancelar";
  } else if(kind==="results") {
    title("Resultados",data.length.toLocaleString("pt-BR")+" jogos");
    const game=data[state.index]; if(game && cover(game))hero(cover(game)); if(game) text(game.name);
    // Only allocate the visible actions in large result sets.
    const first=Math.floor(state.index/size)*size;
    actions.length=first;
    for(const g of data.slice(first,first+size))gameRow(g);
    actions.length=data.length;
  } else if(kind==="editions") {
    title("Escolha a edição",guestSaves ? saveNotice(data[0]) : "Saves compartilhados");
    text("O índice não identifica a edição. Abrir o jogo não carrega um estado.");
    for(const game of data) add(game.key.split("|").slice(1).join("|"),()=>launchGame(game),game.core);
  } else if(kind==="card") {
    const g=data,personal=!partyContext(),rec=personal ? entryFor(g) : {};
    const button=(icon,name,action,toggle)=>actions.push({icon,name,action,toggle});
    if(g.storeGame)button("store","Onde jogar",()=>launchGame(g));
    else if(g.native)button(g.wanted?"bookmark":"controller",g.wanted?"Ver situação":"Onde jogar",()=>launchGame(g));
    else if(!g.libraryRemote)button("play","Jogar",()=>launchGame(g));
    if(g.port && personal)button("controller","Port",()=>showPanel("port",g));
    if(g.mods)button("mods","Mods",()=>showPanel("mods",g));
    const saveIndex=saved.indexOf(ownSave(g));
    if(saveIndex>=0)button("cloudSave","Ver saves",()=>{closePanel();slot=saveIndex;savesOrigin=g;openSaves();});
    libraryCardActions(g,button);
    if(!g.libraryRemote && (personal || !g.storeGame))button("more","Mais opções",()=>showPanel("more",g));
    if(personal && !g.libraryRemote)button(favorites.includes(g)?"star":"starOutline","Favorito",()=>{toggleFavorite(g);draw();renderPanel();},favorites.includes(g));
    state.actions=actions;state.size=actions.length;state.width=actions.length;
    state.index=Math.max(0,Math.min(actions.length-1,state.index));
    return drawDetails(host,g,actions,state.index,rec);
  } else if(kind==="more") {
    const g=data,personal=!partyContext(),rec=personal ? entryFor(g) : {};
    title(displayTitle(g.name),"Mais opções");
    if(g.cover || g.square)hero(coverUrl(g,true));
    if(personal) {
      cycle("Progresso",["Sem marca","Quero jogar","Jogando","Zerado"],rec.stage||"Sem marca",stage=>updateRecord(g,{stage}));
      cycle("Avaliação",[0,1,2,3,4,5],rec.rating||0,rating=>updateRecord(g,{rating}));
    }
    if(!g.storeGame)add("Controles e detalhes",()=>showPanel("details",g));
    if(personal && !g.native && !g.storeGame)add("Bloom Doctor",()=>showPanel("report",g),rec.issue|| (rec.failure?"Falha ao abrir":"Compatibilidade"));
    const history=personal && saved.find(s=>s.game===g)?.history.filter(h=>h.thumb);
    if(history?.length)add("Ver capturas",()=>showPanel("album",history));
  } else if(kind==="upgrades") {
    title(data.name,"Mods");
    const current=data.games[state.index];
    if(cover(current))hero(cover(current));
    text(current.visual || current.port.name);
    for(const g of data.games) add(g.port?.name || shownName(g),()=>{
      if(g.port && !partyContext())showPanel("port",g);
      else openCard(g);
    },g.port ? shownName(g) : g.visual);
  } else if(kind==="port") {
    const port=data.port;
    title(port.name,"Aplicativo do Xbox");
    if(cover(data))hero(cover(data));
    text("O port usa saves próprios, fora da sincronização do RetroArch.");
    if(port.tip)text(port.tip);
    text("Se não abrir, procure "+port.app+" em Meus jogos e apps no Dev Mode.");
    if(!partyContext())add("Abrir port",()=>post("port",{port:port.id}));
    add("Voltar",popPanel);
  } else if(kind==="mods") {
    title("Mods de "+displayTitle(data.name),data.mods.length+(data.mods.length===1?" versão":" versões"));
    const mod=data.mods[state.index];
    if(cover(data))hero(cover(data));
    if(mod)text(mod.description||mod.name);
    for(const g of data.mods)add(g.name,()=>openCard(g),g.kind);
    footer="↑ ↓  Escolher       A  Ver mod       B  Voltar";
  } else if(kind==="details") {
    const guide=galaxyControls(data);
    title(guide?"Controles e detalhes":"Detalhes",data.system);
    if(data.cover || data.square)hero(cover(data));
    text(data.name);text(data.core||"");
    if(data.native){
      for(const line of [data.controls,...data.native.dicas])list.append(label("div",line));
    } else if(guide){
      for(const line of guide) list.append(hint(label("div",""),line));
      footer="Mapeamento do SSD　　 B  Voltar";
    } else text(data.controls || "Consulte o mapeamento no menu do emulador.");
    text(data.description||"");add("Voltar",popPanel);
  } else if(kind==="personal") {
    title("Minha coleção",profile);hero(icon(avatar));text(matches(confirmedSessions().length)+(confirmedSessions().length===1?" confirmada":confirmedSessions().length?" confirmadas":""));
    for(const stage of ["Quero jogar","Jogando","Zerado"]) {
      const games=all.filter(g=>entryFor(g).stage===stage);
      add(stage,()=>{if(games.length)showPanel("results",games);},String(games.length));
    }
    goto("Calendário","calendar");goto("Histórico e retrospectiva","history");goto("Recordes","bests");goto("Máquina do tempo","years");
    if(!partyContext())add("Álbum de memórias",()=>showPanel("album",saved.flatMap(s=>s.history.filter(h=>h.thumb).map(h=>({...h,name:s.game.name})))));
    goto("Medalhas Bloom","medals");goto("Para você","recommend");
  } else if(kind==="medals"){
    const badges=medals(records,confirmedSessions());
    title("Medalhas Bloom",profile);
    hero(icon(avatar));text(badges.filter(b=>b.count>=b.target).length+" de "+badges.length+" medalhas locais");
    text("Baseadas nas partidas confirmadas e nas suas marcações, independentes do RetroAchievements.");
    for(const b of badges)add((b.count>=b.target?"Conquistada · ":"")+b.name,()=>showPanel("history"),Math.min(b.count,b.target)+"/"+b.target+" "+b.unit);
    footer="A  Retrospectiva       B  Voltar";
  } else if(kind==="recommend"){
    const picks=suggest(all,records,favorites);
    title("Para você",profile);
    text("Jogos ainda não abertos, escolhidos pelos seus gêneros favoritos, avaliações e lista Quero jogar.");
    if(!picks.length){text("Marque um jogo como Quero jogar ou favorite um título com gênero.");add("Buscar jogos",()=>showPanel("filter",{}));}
    for(const g of picks)gameRow(g,genreOf(g));
  } else if(kind==="history") {
    const confirmed=sessions.filter(s=>s.attempt);
    const year=state.year??new Date().getFullYear(),stats=yearSummary(confirmed,year);
    title("Retrospectiva "+year,"LB / RB muda o ano");
    text(stats.total+" partidas confirmadas · "+stats.distinct+" jogos");text(stats.minutes+" fora do Bloom em sessões com retorno.");
    const map=new Map(everything().map(g=>[g.key,g]));
    const best=map.get(stats.ranking[0]?.[0]);
    if(best){if(best.cover || best.square)hero(cover(best));text("Mais jogado · "+displayTitle(best.name));}
    for(const s of confirmed.filter(s=>new Date(s.start).getFullYear()===year)) {
      const g=map.get(s.key);if(g)gameRow(g,stamp(s.start)+(s.duration?" · "+lengthOf(s.duration):""));
    }
  } else if(kind==="calendar") {
    const now=new Date(), shown=new Date(state.month ?? now);
    const month=memories.month(confirmedSessions(),shown.getFullYear(),shown.getMonth());
    const current=shown.getFullYear()===now.getFullYear() && shown.getMonth()===now.getMonth();
    if(state.month===undefined){state.month=shown.getTime();state.index=current?now.getDate()-1:0;}
    title(shown.toLocaleDateString("pt-BR",{month:"long",year:"numeric"}),"LB / RB muda o mês");
    footer="Setas  Escolher dia       A  Ver partidas       B  Voltar";
    size=31;width=7;
    list.style.setProperty("--lead",month.lead+1);
    for(const day of ["D","S","T","Q","Q","S","S"]){const name=label("b",day);name.setAttribute("aria-hidden","true");list.append(name);}
    const best=gameByKey(month.top);
    if(best && (best.cover||best.square))hero(cover(best));
    if(month.total){
      text(matches(month.total)+" · "+(month.distinct===1?"1 jogo":month.distinct+" jogos"));
      text((month.played===1?"1 dia":month.played+" dias")+" com partida"+(month.duration?" · tempo estimado de "+lengthOf(month.duration):""));
      text("Mais jogado · "+(best?displayTitle(best.name):"Jogo fora do SSD"));
    } else text("Nenhuma partida confirmada neste mês.");
    month.days.forEach((d,i)=>{
      const count=d.list.length;
      actions.push({name:String(i+1),sub:count?count+"×":"",played:count>0,today:current&&i+1===now.getDate(),
        label:longDay(d.day)+", "+matches(count)+(d.duration?", "+lengthOf(d.duration):""),
        action:()=>count?showPanel("day",d):notify("Nenhuma partida confirmada neste dia.")});
    });
  } else if(kind==="day") {
    title(longDay(data.day),profile);
    const best=gameByKey(data.list[0].key);
    if(best && (best.cover||best.square))hero(cover(best));
    text(matches(data.list.length)+(data.duration?" · tempo estimado de "+lengthOf(data.duration):""));
    for(const s of data.list){
      const g=gameByKey(s.key);
      const note=new Date(s.start).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})+(s.duration?" · "+lengthOf(s.duration):"");
      if(g)gameRow(g,note);
      else add("Jogo fora do SSD",()=>notify("Este jogo não está no SSD conectado."),note);
    }
  } else if(kind==="bests") {
    const best=memories.bests(confirmedSessions());
    const nameFor=key=>{const g=gameByKey(key);return g?displayTitle(g.name):"Jogo fora do SSD";};
    title("Recordes",profile);hero(icon(avatar));
    text("Contam só partidas confirmadas. O tempo é o período fora do Bloom.");
    if(best.longest)add("Maior sessão",()=>showPanel("calendar"),lengthOf(best.longest.duration)+" · "+nameFor(best.longest.key));
    if(best.busiest)add("Dia mais jogado",()=>showPanel("calendar"),longDay(best.busiest.day)+" · "+(best.busiest.duration?lengthOf(best.busiest.duration):matches(best.busiest.count)));
    if(best.days){add("Dias seguidos",()=>showPanel("medals"),String(best.streak));add("Dias com partida",()=>showPanel("calendar"),String(best.days));}
  } else if(kind==="years") {
    title("Máquina do tempo","Jogos com ano conhecido");
    const years=new Map();
    for(const g of all)if(g.year){if(!years.has(g.year))years.set(g.year,[]);years.get(g.year).push(g);}
    for(const [y,games] of [...years].sort(([a],[b])=>a-b))add(String(y),()=>showPanel("results",games),games.length+" jogos");
    const first=years.get(Number(actions[state.index]?.name))?.[0];if(first?.cover || first?.square)hero(cover(first));
    text("Datas extraídas do catálogo local.");
  } else if(kind==="album") {
    title("Álbum de memórias","Capturas dos saves compartilhados");
    if(data.length)hero(data[state.index].thumb);
    data.forEach((h,i)=>add(h.name||stamp(h.date),()=>{state.index=i;renderPanel();},h.name?stamp(h.date):"",h.thumb));
  } else if(kind==="party") {
    title("Festa","Abertura de jogos bloqueada para proteger os saves pessoais");
    const pool=all.filter(g=>g.tags[0]>=2&&!g.wanted);
    if(party.qr){
      hero(party.qr);text("Veja o placar no Wi-Fi da casa. Para votar, peça o convite ao anfitrião.");
      text(party.url);text("O responsável organiza com o QR privado guardado fora da TV.");
    }
    else text("Conecte o SSD com o índice da festa para usar o celular.");
    add("Sortear multiplayer",()=>openCard(pickOne(pool)),pool.length+" jogos");
    add("Escolher número de jogadores",()=>showPanel("filter",{players:2,scope:pool}));
    add("Desafio surpresa",()=>{state.challenge=pickOne(["Quem vencer passa o controle.","Duplas trocam de parceiro a cada rodada.","Melhor de três, sem repetir personagem.","Quem perdeu escolhe a próxima pista."]);renderPanel();});
    if(state.challenge)text(state.challenge);
    if(party.url)goto("Placar e votação","score");
  } else if(kind==="network") {
    title("Sistema e SSD",capacity||"Armazenamento local");
    text(all.length.toLocaleString("pt-BR")+" jogos em "+systems.length+" plataformas"+
      (mods.length?" e "+mods.length.toLocaleString("pt-BR")+" mods":""));
    text(connectedParty?"Festa conectada":"Festa sem conexão confirmada");
    if(!partyContext()) {
      text(snapshot?"Saves conferidos em "+snapshot:"Lista de saves indisponível");
      const sync=connectedParty && live?.health;
      text(sync?.online?"WebDAV · "+sync.matches+"/"+sync.total+" arquivos iguais ao último backup do Xbox · "+stamp(sync.checked):"WebDAV sem verificação recente");
      text("A comparação usa o backup, sem ler o console ao vivo.");
    }
    cycle("Descanso de tela",["Desligado","2 min","5 min","10 min"],styles.idle||"Desligado",v=>setStyle("idle",v));
    add("Reler SSD",()=>{closePanel();rescan();});
    add("Diagnóstico do Xbox",()=>{closePanel();post("diagnostics");});
  } else if(kind==="doctor") {
    const problems=everything().filter(g=>entryFor(g).failure||entryFor(g).issue);
    title("Bloom Doctor",problems.length+" jogos com pendências");
    text("O Xbox informa se aceitou abrir o emulador. Para registrar tela preta ou controle invertido, abra a ficha do jogo e selecione Bloom Doctor.");
    text("Os relatos ficam neste perfil. Nenhuma configuração é alterada.");
    goto("Verificação da biblioteca","audit");
    add("Diagnóstico do Xbox",()=>{closePanel();post("diagnostics");});
    for(const g of problems)add(displayTitle(g.name),()=>showPanel("report",g),entryFor(g).issue||"Falha ao abrir",cover(g));
  } else if(kind==="outcome") {
    const {game,request}=data;
    title(request.doctor?"Teste do Bloom Doctor":"De volta ao Bloom",game.name);
    text(request.doctor?"O jogo funcionou no teste?":"Você conseguiu jogar?");
    text(request.doctor?"Este teste não entra no histórico de partidas.":"Só confirme se jogou. O tempo fora do Bloom é uma estimativa.");
    add(request.doctor?"Funcionou":"Sim, joguei",()=>recordResult(data,"Funciona"));
    for(const issue of ["Tela preta","Controle","Lentidão","Fecha sozinho"])
      add(issue,()=>recordResult(data,issue));
    add("Sem confirmação",popPanel);
    footer="A  Registrar resultado       B  Sair sem confirmar";
  } else if(kind==="suggestion") {
    const {game,from}=data;
    title(from+" sugeriu",displayTitle(game.name));
    hero(cover(game));
    add("Ver o jogo",()=>{popPanel();openCard(game);});
    add("Agora não",popPanel);
  } else if(kind==="switchOnly") {
    const {lado}=data.native;
    title(data.wanted?"Na lista":"Joga no Switch",displayTitle(data.name));
    hero(cover(data));
    if(data.wanted){
      text("Este jogo de Switch ainda não foi comprado. Depois da compra, ele entra no sorteio e na Festa.");
    } else {
      text("Este jogo não roda no Xbox. Ligue o Switch na TV e escolha Jogar no Bloom dele.");
      text("Lado "+(lado==="original"?"Original":"Desbloqueado")+", até "+data.native.jogadores+" pessoas.");
    }
    if(partyContext()&&!data.wanted)text("Na Festa, marque quem ganhou pelo placar.");
    add("Controles e dicas",()=>showPanel("details",data));
    add("Voltar",popPanel);
  } else if(kind==="sharedSaves") {
    title("Jogar em grupo",displayTitle(data.name));
    text("O emulador usa uma pasta de saves só. Salvar por cima pode mudar o progresso de Pedro, Ronaldo e Gustavo.");
    text("Se o jogo pedir, use um espaço vazio. A partida não entra no histórico de ninguém.");
    add("Voltar",popPanel);
    add("Jogar com os saves compartilhados",()=>{popPanel();launchWithSharedSaves(data);});
  } else if(kind==="failed") {
    const {game,message,request}=data;
    title("O jogo não abriu",displayTitle(game.name));
    text(message);
    add("Tentar de novo",()=>{
      popPanel();
      if(request.party)launchWithSharedSaves(game);
      else launchGame(game,request.doctor);
    });
    if(!request.party)add("Ver no Bloom Doctor",()=>{popPanel();showPanel("report",game);});
    add("Voltar",popPanel);
  } else if(kind==="report") {
    const g=data,r=entryFor(g);
    title("Bloom Doctor",g.name);
    if(g.cover || g.square)hero(cover(g));
    text(g.system+" · "+(g.core||"Emulador"));
    if(r.checked)text(stamp(r.checked)+" · "+(resultLabels[r.outcome] || "Registro anterior"));
    if(r.failure)text(r.failure);
    if(r.testedAt)text(stamp(r.testedAt)+" · "+r.tested);
    text(r.issue==="Controle"?"Compare o direcional e o analógico no emulador. Confira o remapeamento da porta 1.":r.issue==="Tela preta"?"Abra o mesmo arquivo direto no emulador e confira o núcleo e a BIOS.":g.controls||"Registre como o jogo funcionou neste console.");
    cycle("Meu teste",["Sem teste","Funciona","Controle","Tela preta","Lentidão","Fecha sozinho"],r.issue||r.tested||"Sem teste",v=>{
      updateRecord(g,{tested:v,testedAt:Date.now(),issue:["Sem teste","Funciona"].includes(v)?null:v});
    });
    add("Testar de novo",()=>launchGame(g,true),saveNotice(g));
    if(!g.storeGame)add("Controles e detalhes",()=>showPanel("details",g));
    add("Voltar",popPanel);
  } else if(kind==="audit") {
    title("Verificação local","Catálogo do SSD");
    const missing=all.filter(g=>!g.cover && !g.square);
    text(missing.length+" jogos sem capa registrada");
    text(all.filter(g=>g.square).length+" capas quadradas no índice");
    text("A lista verifica referências. A abertura no emulador depende do núcleo e dos arquivos do jogo.");
    if(party.audit)for(const note of party.audit)text(note);
    if(missing.length)add("Ver jogos sem capa",()=>showPanel("results",missing));
    add("Voltar",popPanel);
  } else if(kind==="resume") {
    title("Saves e conquistas","RetroArch");
    text("Conquistas · Entre na sua conta RetroAchievements em Configurações › Conquistas do RetroArch.");
    text("Para retomar um estado, abra o jogo e use Carregar estado no menu rápido, se disponível. O modo Hardcore pode impedir o carregamento.");
    add("Abrir Saves",()=>{closePanel();openSaves();});
    if(recent[0])gameRow(recent[0],"Reabrir último jogo");
  } else if(kind==="score") {
    drawScore(state,actions,title,text);
    head.lastElementChild.setAttribute("role","status");
    footer=live?.room && !live.room.closed ?
      "LB / RB  Aba     ↑ ↓  Escolher     A  "+(state.tab?"Atualizar":"Ver")+"     B  Voltar" :
      "↑ ↓  Escolher     A  Confirmar     B  Voltar";
  }
  head.firstElementChild.id="panel-title";
  state.actions=actions;state.size=size;state.width=width;
  state.index=Math.max(0,Math.min(actions.length-1,state.index));
  if(settingsViews.includes(kind)) {
    const {name}=actions[state.index];
    const about=label("div","");about.className="about";
    about.append(settingGlyph(name),label("h3",name),label("p",settingLooks[name]?.[2] ?? "Escolha os jogos que ficam em cada aparelho."));
    side.prepend(about);
  }
  if(actions[state.index]?.game?.storeGame)footer="View  Ficha       A  Onde jogar       B  Voltar";
  else if(actions[state.index]?.game)footer="View  Ficha       A  Jogar       B  Voltar";
  const start=Math.floor(state.index/size)*size;
  if (!actions.length && kind!=="padtest")list.append(hint(label("p",""),"Nada por aqui ainda. Pressione B para voltar."));
  for(const [i,a] of actions.slice(start,start+size).entries()){
    const item=label("div","");item.className="plus-item";
    item.setAttribute("role","button");
    if(a.game || a.label)item.setAttribute("aria-label",a.label || gameLabel(a.game));
    if(a.played)item.classList.add("played");
    if(a.today)item.classList.add("today");
    if(a.art){const img=artwork(a.art);img.onerror=()=>img.remove();item.append(img);}
    item.append(label("strong",a.name));if(a.sub)item.append(label("small",a.sub));
    if(setting)dressSetting(item,a);
    item.classList.toggle("focused",start+i===state.index);list.append(item);
  }
  if(actions.length>size && kind!=="calendar")footer="LT / RT  Página     "+(state.index+1)+" / "+actions.length+"     "+footer;
  foot.append(hint(label("span",""),footer));
}
function panelInput(key) {
  const s=trail.at(-1);
  const previous=s.index;
  if(s.kind==="padtest"){
    if(key==="b" && s.data.pressed==="b"){sound("back");return popPanel();}
    s.data.pressed=key;s.data.count++;
    sound("move");
    return renderPanel();
  }
  if(s.kind==="guide" && key==="b")return guideMove(s,-1);
  if(s.kind==="welcome" && key!=="left" && key!=="right" && key!=="a")return;
  if(key==="b") {sound("back");return popPanel();}
  if(key==="menu" && s.actions[s.index]?.game)return showPanel("quick",s.actions[s.index].game);
  if(key==="menu")return closePanel();
  if(s.kind==="score" && live?.room && !live.room.closed && (key==="lb"||key==="rb")){
    s.tab=((s.tab||0)+(key==="rb"?1:2))%3;
    s.index=0;
    sound("tab");
    return renderPanel();
  }
  if(s.kind==="keyboard"){
    if(key==="x")query=query.slice(0,-1);
    if(key==="rb"&&query.length<40)query+=" ";
    if(key==="lb" && s.data.scope) s.data.scope=null;
    if(key==="y"){
      s.data.query=query.trim();
      if (!s.data.quick) return popPanel();
      const found=filteredGames(s.data);
      if (found.length) return showPanel("results",found);
      return notify("Nenhum jogo encontrado.");
    }
  }
  if(s.kind==="history" && (key==="lb"||key==="rb")){
    s.year=Math.min(new Date().getFullYear(),(s.year??new Date().getFullYear())+(key==="lb"?-1:1));s.index=0;
  }
  if(s.kind==="calendar" && (key==="lb"||key==="rb")){
    turnMonth(s,key==="lb"?-1:1);
    sound("tab");
    return renderPanel();
  }
  const item=s.actions[s.index];
  if (key==="view" && item?.game) return openCard(item.game);
  if(item && (key==="a" || (s.kind!=="card" && item.action.length && ["left","right"].includes(key)))) {
    item.action(key==="left"?-1:1);
    const next=trail.at(-1);
    if(next && next!==s) sound(next.kind==="album"?"album":next.kind==="profiles"?"user":"open");
    return;
  }
  if(s.actions.length && ["lt","rt"].includes(key))s.index=Math.max(0,Math.min(s.actions.length-1,s.index+(key==="lt"?-s.size:s.size)));
  // Os botões da ficha ficam lado a lado; cima e baixo também andam entre eles.
  else if(s.kind==="card")s.index=Math.max(0,Math.min(s.actions.length-1,s.index+(key==="right"||key==="down"?1:key==="left"||key==="up"?-1:0)));
  else s.index=s.kind==="calendar" ? calendarMove(s.index,s.actions.length,key) :
    gridMove(s.index,s.actions.length,s.width,key);
  if(s.index!==previous)sound("move");
  renderPanel();
}
let requestedTrack = "";
// As gravações não vêm no pacote público: o que faltar neste console dá lugar à música do Início.
const missingTracks = new Set();
function placeTrack() {
  if (trail.some(({kind}) => kind === "party")) return "party";
  if (!saves.hidden) return "saves";
  return page === 1 || !browse.hidden ? "biblioteca" : "";
}
function chosenTrack() {
  if (!playerChosen || !windowActive || document.hidden) return "";
  if (styles.music === "SSD") return "ssd";
  if (styles.music !== "Automática") return "";
  return [placeTrack(), isDaytime() ? "dia" : "noite"].find(track => track && !missingTracks.has(track)) || "";
}
function trackMissing(track) {
  if (!requestedTrack || requestedTrack !== track) return;
  if (track === "ssd") return notify("Não foi possível tocar BloomAvatars/music.wav no SSD.");
  missingTracks.add(track);
  ambient();
}
// Passar depressa por uma tela não troca a música.
const trackDelay = 800;
let trackTimer;
function followPlace() {
  clearTimeout(trackTimer);
  trackTimer = setTimeout(() => { if (ready && chosenTrack() !== requestedTrack) ambient(); }, trackDelay);
}
function ambient(reset = false) {
  if (reset) missingTracks.clear();
  const playing = playerChosen && windowActive && !document.hidden;
  const track = chosenTrack();
  requestedTrack = track;
  post("ambient",{enabled:!!track, track, effects:playing && prefs.sound, reset});
}
function resetIdle() {
  clearTimeout(idle);clearInterval(slide);
  const screen=document.querySelector("#rest");
  const wasOpen=!screen.hidden;
  screen.hidden=true;screen.replaceChildren();
  const minutes=parseInt(styles.idle,10);
  if(playerChosen && !partyContext() && minutes && !document.hidden)idle=setTimeout(()=>{
    if(trail.length || !avatars.hidden || !diagnostics.hidden || !ready || document.hidden)return;
    const images=saved.flatMap(s=>s.history.filter(h=>h.thumb).map(h=>h.thumb));
    if(!images.length)return;
    let n=0;
    const next=()=>screen.replaceChildren(artwork(images[n++%images.length]));
    screen.hidden=false;next();slide=setInterval(next,12000);
  },minutes*60000);
  return wasOpen;
}

function doctorRecord(previous,failure,time) {
  return {...previous,failure,checked:time};
}
function medals(book,list=[]) {
  const games=Object.values(book);
  const played=games.filter(g=>g.confirmed).length;
  return [
    {name:"Primeiros passos",count:played,target:1,unit:"jogo jogado"},
    {name:"Créditos finais",count:games.filter(g=>g.stage==="Zerado").length,target:1,unit:"zerado"},
    {name:"Explorador",count:played,target:10,unit:"jogos jogados"},
    {name:"Crítico",count:games.filter(g=>g.rating>0).length,target:5,unit:"avaliações"},
    {name:"Veterano",count:games.filter(g=>g.stage==="Zerado").length,target:10,unit:"zerados"},
    ...memories.badges(list)
  ];
}
function suggest(library,book,stars) {
  const favoritesSet=new Set(stars);
  const genres=new Map(),seen=new Set(),pool=[];
  const title=g=>fold(displayTitle(g.name));
  for(const g of library){
    const r=book[g.key]||{},genre=genreOf(g);
    if(r.confirmed||r.launches||r.stage==="Zerado")seen.add(title(g));
    if(genre!=="Outros" && (favoritesSet.has(g)||r.rating>=4||r.confirmed||r.launches))
      genres.set(genre,(genres.get(genre)||0)+(favoritesSet.has(g)?4:0)+(r.rating||0)+Math.min(3,r.confirmed||r.launches||0));
  }
  for(const g of library){
    const r=book[g.key]||{};
    if(r.failure||r.issue||seen.has(title(g))||r.rating<=2&&r.rating>0)continue;
    const score=(r.stage==="Quero jogar"?1000:0)+(genres.get(genreOf(g))||0);
    if(score)pool.push({g,score});
  }
  const result=[];
  for(const {g} of pool.sort((a,b)=>b.score-a.score)){
    if(seen.has(title(g)))continue;
    seen.add(title(g));result.push(g);
    if(result.length===24)break;
  }
  return result;
}
function tintFor(key) {
  let hash=0;
  for(const c of key) hash=(hash*31+c.charCodeAt(0))>>>0;
  return "tone"+hash%6;
}
