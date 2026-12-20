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
let styles = {}, party = {}, capacity = "", live = null;
function pollPanel() {
  if (!document.hidden && party.url && ["score","network"].includes(trail.at(-1)?.kind)) post("party");
}
setInterval(pollPanel,5000);
const currentGame = () => page === 1 ? games()[gameIndex] : shelf[cursor];
const entryFor = g => records[g.key] ?? {};
const selectedProfile = () => profile === "Festa";
function refreshProfile() {
  records = readValue(scoped("records"), {});
  sessions = readValue(scoped("sessions"), []);
  styles = readValue(scoped("style"), {});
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
  Object.assign(prefs,{theme:"dark",sound:true,motion:!matchMedia("(prefers-reduced-motion: reduce)").matches},readValue(scoped("bloom-settings"),{}));
  const map = new Map(all.map(g=>[g.key,g]));
  const load = k => readKeys(k).map(key=>map.get(key)).filter(Boolean);
  recent = load("recent");
  favorites = load("favorites");
  loadAvatar(hasPack);
  refreshProfile();
  ambient();
  resetIdle();
  groups[3].games = favorites;
  subset = null;
  positions.fill(0);
  changePage(0);
  cursor = 0;
  closePanel();
  draw();
  if (!all.length) notify("Conecte o SSD e pressione A para reler.",true);
  else if (selectedProfile()) showPanel("party");
  else notify(profile + " · " + saveNotice());
}
function closePanel() {
  trail = [];
  panel().hidden = true;
  panel().replaceChildren();
}
function showPanel(kind, data, index=0) {
  trail.push({kind,data,index});
  pollPanel();
  renderPanel();
}
function popPanel() {
  trail.pop();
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
  renderPanel();
}
const pickOne = values => values[Math.floor(Math.random()*values.length)];
const genreOf = g => g.tags[1] || g.genre || "Outros";
const dateOf = t => new Date(t).toLocaleDateString("pt-BR");
const lengthOf = ms => Math.round(ms/60000) + " min";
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
  return (filter.scope || all).filter(g=>(!needle || g.search.includes(needle)) &&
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
function renderPanel() {
  const state=trail.at(-1), {kind,data}=state;
  const host=panel();
  host.hidden=false;
  host.dataset.view=kind;
  const head=label("div",""), side=label("div",""), list=label("div",""), foot=label("p","");
  head.className="plus-head"; side.className="plus-side"; list.className="plus-list";
  host.replaceChildren(head,side,list,foot);
  const actions=[];
  const add=(name,action,sub="",art="")=>actions.push({name,action,sub,art});
  const title=(name,note="")=>head.append(label("h2",name),label("small",note));
  const text=(value)=>side.append(label("p",value));
  const hero=(src)=>{const img=artwork(src);img.onerror=()=>img.remove();side.append(img);};
  const cover=g=>coverUrl(g);
  const gameRow=(g,note=g.system)=>actions.push({
    name:g.name, action:()=>launchGame(g), game:g, sub:note, art:cover(g)
  });
  const goto=(name,key,sub="")=>add(name,()=>showPanel(key),sub);
  const cycle=(name,values,current,save)=>add(name,d=>save(values[(values.indexOf(current)+d+values.length)%values.length]),current===0?"Sem nota":String(current||"Todos"));
  let width=1, size=6;
  foot.textContent="↑ ↓  Escolher       A  Confirmar       B  Voltar";
  if (kind==="center") {
    title("Central",profile);
    hero(icon(avatar)); text("↑ na tela inicial troca de perfil.");
    goto("Perfis","profiles"); add("Buscar e filtrar",()=>showPanel("filter",{}));
    goto("Minha coleção","personal"); goto("Festa","party");
    goto("Personalizar","style"); goto("Sistema e ajustes","network","Bloom Doctor");
  } else if (kind==="profiles" || kind==="welcome") {
    if(kind==="welcome"){
      width=profiles.length;
      foot.textContent="← →   Escolher perfil　　A   Entrar";
    }
    title("Quem vai jogar?", "Favoritos e histórico individuais");
    text("Os saves dos emuladores são compartilhados neste Xbox.");
    for(const name of profiles) {
      add(name,()=>switchProfile(name),name===profile?"Em uso":name==="Festa"?"Multiplayer":"",icon(profileAvatar(name)));
    }
    if(kind==="profiles" && !selectedProfile())add("Editar meu avatar",()=>{closePanel();chooseAvatar("view");});
  } else if (kind==="style") {
    title("Personalizar",profile); hero(icon(avatar)); text("As preferências ficam neste perfil.");
    foot.textContent="← →  Alterar       A  Avançar       B  Voltar";
    for(const [k,name,opts] of [
      ["accent","Destaque",["Menta","Uva","Oceano","Coral"]],
      ["background","Fundo",["Original","16 bits","Arcade","Noite","Minha foto","Por jogo"]],
      ["contrast","Contraste",["Padrão","Alto"]],["size","Texto",["Padrão","Grande"]],
      ["idle","Descanso",["Desligado","2 min","5 min","10 min"]],
      ["music","Música ambiente",["Desligada","Ligada"]]
    ]) cycle(name,opts,styles[k]||opts[0],v=>{setStyle(k,v);ambient();});
    text("Para usar sua foto ou música, coloque wallpaper.jpg ou music.wav em BloomAvatars.");
  } else if (kind==="filter") {
    title("Buscar e sortear","Ajuste com ← →");
    const found=filteredGames(data);
    text(found.length.toLocaleString("pt-BR")+" jogos");
    text("O sorteio usa todos os filtros ativos.");
    add("Nome do jogo",()=>{query=data.query||"";showPanel("keyboard",data);},data.query||"Digitar");
    for(const [key,name,opts] of [["system","Plataforma",systems.map(s=>s.name)],["genre","Gênero",[...new Set(all.map(genreOf))].sort()],["players","Mínimo de jogadores",[2,3,4,5,6,8]]])
      cycle(name,["",...opts],data[key]||"",v=>{data[key]=v;renderPanel();});
    add("Mostrar resultados",()=>{if(found.length)showPanel("results",found);},String(found.length));
    add("Sortear jogo",()=>openCard(pickOne(found)));
  } else if(kind==="keyboard") {
    title("Buscar",query+"▏");
    const found=filteredGames({...data,query});
    if(data.scope) text("Nesta lista · LB para buscar em todos");
    text(found.length+" resultados"); for (const g of found.slice(0,4)) text(displayTitle(g.name));
    width=6;size=36;
    for(const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") add(ch,()=>{if(query.length<40)query+=ch;renderPanel();});
    foot.textContent="A  Digitar      X  Apagar      RB  Espaço      Y  Aplicar      B  Cancelar";
  } else if(kind==="results") {
    title("Resultados",data.length.toLocaleString("pt-BR")+" jogos");
    const game=data[state.index]; if(game && cover(game))hero(cover(game)); if(game) text(game.name);
    // Only allocate the visible actions in large result sets.
    const first=Math.floor(state.index/size)*size;
    actions.length=first;
    for(const g of data.slice(first,first+size))gameRow(g);
    actions.length=data.length;
  } else if(kind==="editions") {
    title("Escolha a edição","Saves compartilhados");
    text("O índice não identifica a edição. Abrir o jogo não carrega um estado.");
    for(const game of data) add(game.key.split("|").slice(1).join("|"),()=>launchGame(game),game.core);
  } else if(kind==="card") {
    const g=data,personal=!partyContext(),rec=personal ? entryFor(g) : {};
    title(displayTitle(g.name),[g.system,g.year,genreOf(g),g.tags[0]?g.tags[0]+"P":"",g.developer].filter(Boolean).join("  ·  "));
    if(g.cover || g.square)hero(coverUrl(g,true));
    if(g.description)text(g.description);
    text([g.core,rec.confirmed?rec.confirmed+" partidas":"",rec.rating?rec.rating+" / 5":""].filter(Boolean).join("  ·  "));
    add(personal?"Jogar":"Abertura bloqueada",()=>launchGame(g),saveNotice());
    if(personal) {
      add(favorites.includes(g)?"Remover dos favoritos":"Favoritar",()=>{toggleFavorite(g);draw();renderPanel();});
      cycle("Progresso",["Sem marca","Quero jogar","Jogando","Zerado"],rec.stage||"Sem marca",stage=>updateRecord(g,{stage}));
      cycle("Avaliação",[0,1,2,3,4,5],rec.rating||0,rating=>updateRecord(g,{rating}));
    }
    add("Controles e detalhes",()=>showPanel("details",g));
    if(personal)add("Bloom Doctor",()=>showPanel("report",g),rec.issue|| (rec.failure?"Falha ao abrir":"Compatibilidade"));
    const saveIndex=personal ? saved.findIndex(s=>s.game===g) : -1;
    if(saveIndex>=0) {
      const {history}=saved[saveIndex];
      add("Ver saves",()=>{closePanel();slot=saveIndex;openSaves();},stamp(history[0].date));
      if(history.some(h=>h.thumb))add("Ver capturas",()=>showPanel("album",history.filter(h=>h.thumb)));
    }
  } else if(kind==="details") {
    const guide=galaxyControls(data);
    title(guide?"Controles e detalhes":"Detalhes",data.system);
    if(data.cover || data.square)hero(cover(data));
    text(data.name);text(data.core||"");
    if(guide){
      for(const line of guide) list.append(label("div",line));
      foot.textContent="Mapeamento do SSD　　 B  Voltar";
    } else text(data.controls || "Consulte o mapeamento no menu do emulador.");
    text(data.description||"");add("Voltar",popPanel);
  } else if(kind==="personal") {
    title("Minha coleção",profile);hero(icon(avatar));text(sessions.filter(s=>s.attempt).length+" partidas confirmadas");
    for(const stage of ["Quero jogar","Jogando","Zerado"]) {
      const games=all.filter(g=>entryFor(g).stage===stage);
      add(stage,()=>{if(games.length)showPanel("results",games);},String(games.length));
    }
    goto("Histórico e retrospectiva","history");goto("Máquina do tempo","years");
    if(!partyContext())add("Álbum de memórias",()=>showPanel("album",saved.flatMap(s=>s.history.filter(h=>h.thumb).map(h=>({...h,name:s.game.name})))));
    goto("Medalhas Bloom","medals");goto("Para você","recommend");
  } else if(kind==="medals"){
    const badges=medals(records);
    title("Medalhas Bloom",profile);
    hero(icon(avatar));text(badges.filter(b=>b.count>=b.target).length+" de "+badges.length+" medalhas locais");
    text("Baseadas nas partidas confirmadas e nas suas marcações, independentes do RetroAchievements.");
    for(const b of badges)add((b.count>=b.target?"Conquistada · ":"")+b.name,()=>showPanel("history"),Math.min(b.count,b.target)+"/"+b.target+" "+b.unit);
    foot.textContent="A  Retrospectiva       B  Voltar";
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
    const map=new Map(all.map(g=>[g.key,g]));
    const best=map.get(stats.ranking[0]?.[0]);
    if(best){if(best.cover || best.square)hero(cover(best));text("Mais jogado · "+displayTitle(best.name));}
    for(const s of confirmed.filter(s=>new Date(s.start).getFullYear()===year)) {
      const g=map.get(s.key);if(g)gameRow(g,stamp(s.start)+(s.duration?" · "+lengthOf(s.duration):""));
    }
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
    const pool=all.filter(g=>g.tags[0]>=2);
    if(party.qr){hero(party.qr);text("Entre pelo celular no Wi-Fi da casa.");text(party.url);}
    else text("Conecte o SSD com o índice da festa para usar o celular.");
    add("Sortear multiplayer",()=>openCard(pickOne(pool)),pool.length+" jogos");
    add("Escolher número de jogadores",()=>showPanel("filter",{players:2}));
    add("Desafio surpresa",()=>{state.challenge=pickOne(["Quem vencer passa o controle.","Duplas trocam de parceiro a cada rodada.","Melhor de três, sem repetir personagem.","Quem perdeu escolhe a próxima pista."]);renderPanel();});
    if(state.challenge)text(state.challenge);
    if(party.url)goto("Placar e votação","score");
    if(!selectedProfile() && party.host)add("Organizar pelo celular",()=>showPanel("host"));
  } else if(kind==="network") {
    title("Sistema",capacity||"Armazenamento local");
    text(all.length.toLocaleString("pt-BR")+" jogos em "+systems.length+" plataformas");
    text(live?"Festa conectada":"Festa sem conexão confirmada");
    if(!partyContext()) {
      text(snapshot?"Índice de saves do SSD · "+snapshot:"Sem índice de saves");
      const sync=live?.health;
      text(sync?.online?"WebDAV · "+sync.matches+"/"+sync.total+" arquivos iguais ao último backup do Xbox · "+stamp(sync.checked):"WebDAV sem verificação recente");
      text("A comparação usa o backup, sem ler o console ao vivo.");
    }
    add("Tema, sons e animações",()=>{closePanel();settingsInput("menu");});
    add("Diagnóstico do Xbox",()=>{closePanel();post("diagnostics");});
    add("Reler SSD",()=>{closePanel();rescan();});
    goto("Bloom Doctor","doctor","Jogos e SSD");
    if(!partyContext())goto("Conquistas e retomada","resume");
  } else if(kind==="doctor") {
    const problems=all.filter(g=>entryFor(g).failure||entryFor(g).issue);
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
    foot.textContent="A  Registrar resultado       B  Sair sem confirmar";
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
    add("Testar de novo",()=>launchGame(g,true),saveNotice());
    add("Controles e detalhes",()=>showPanel("details",g));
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
    title("Festa ao vivo",live?"Atualização a cada 5 s":"Aguardando servidor");
    if(live && Array.isArray(live.ranking) && Array.isArray(live.poll?.choices) && Array.isArray(live.tally) &&
       live.ranking.every(Array.isArray) && live.poll.choices.every(g=>typeof g?.title==="string") &&
       (live.t?.waiting==null || Array.isArray(live.t.waiting))){
      text(live.t?.champion?"Campeão · "+live.t.champion:live.t?.waiting?.slice(0,2).join(" × ")||"Sem torneio em andamento");
      for(const [i,pair] of live.ranking.slice(0,4).entries())text((i+1)+" · "+pair[0]+" · "+pair[1]+" vitórias");
      text(live.poll.closed?"Votação encerrada":"Votação aberta");
      const received=typeof live.selection?.title==="string";
      const options=live.poll.choices.slice(0,5);
      if(received)options.push(live.selection);
      options.forEach((g,i)=>{
        const matches=all.filter(item=>item.system===g.system && (fold(displayTitle(item.name))===fold(g.title)||fold(item.key.split(/[\\/]/).pop().split(" (")[0].replace(/\.[^.]+$/,""))===fold(g.title)));
        add(g.title,()=>{if(matches.length)openCard(matches[0]);else showPanel("filter",{query:g.title});},g===live.selection?"Do celular":String(live.tally[i]||0)+" votos");
      });
    }else add("Tentar novamente",pollPanel);
  } else if(kind==="host") {
    title("Anfitrião","Mostre este código só a quem vai organizar");
    text("Escolha um jogo no catálogo do celular e abra Placar e votação na TV.");
    hero(party.host);text("Controle as votações e o torneio pelo celular.");
    add("Fechar",popPanel);
  }
  head.firstElementChild.id="panel-title";
  state.actions=actions;state.size=size;state.width=width;
  state.index=Math.max(0,Math.min(actions.length-1,state.index));
  if(actions[state.index]?.game)foot.textContent="View / F2  Ficha       A  Jogar       B  Voltar";
  const start=Math.floor(state.index/size)*size;
  if (!actions.length)list.append(label("p","Nada por aqui ainda. Pressione B para voltar."));
  for(const [i,a] of actions.slice(start,start+size).entries()){
    const item=label("div","");item.className="plus-item";
    item.setAttribute("role","button");
    if(a.game)item.setAttribute("aria-label",gameLabel(a.game));
    if(a.art){const img=artwork(a.art);img.onerror=()=>img.remove();item.append(img);}
    item.append(label("strong",a.name));if(a.sub)item.append(label("small",a.sub));
    item.classList.toggle("focused",start+i===state.index);list.append(item);
  }
  if(actions.length>size)foot.textContent="LT / RT  Página     "+(state.index+1)+" / "+actions.length+"     "+foot.textContent;
}
function panelInput(key) {
  const s=trail.at(-1);
  const previous=s.index;
  if(s.kind==="welcome" && key!=="left" && key!=="right" && key!=="a")return;
  if(key==="b") {sound("back");return popPanel();}
  if(key==="menu")return closePanel();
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
  const item=s.actions[s.index];
  if (key==="view" && item?.game) return openCard(item.game);
  if(item && (key==="a" || (item.action.length && ["left","right"].includes(key)))) {
    item.action(key==="left"?-1:1);
    const next=trail.at(-1);
    if(next && next!==s) sound(next.kind==="album"?"album":next.kind==="profiles"?"user":"open");
    return;
  }
  if(s.actions.length && ["lt","rt"].includes(key))s.index=Math.max(0,Math.min(s.actions.length-1,s.index+(key==="lt"?-s.size:s.size)));
  else s.index=gridMove(s.index,s.actions.length,s.width,key);
  if(s.index!==previous)sound("move");
  renderPanel();
}
function ambient() {
  post("ambient",{enabled:styles.music==="Ligada",wallpaper:styles.background==="Minha foto"});
}
function resetIdle() {
  clearTimeout(idle);clearInterval(slide);
  const screen=document.querySelector("#rest");
  const wasOpen=!screen.hidden;
  screen.hidden=true;screen.replaceChildren();
  const minutes=parseInt(styles.idle,10);
  if(playerChosen && !partyContext() && minutes && !document.hidden)idle=setTimeout(()=>{
    if(trail.length || !avatars.hidden || !preferences.hidden || !diagnostics.hidden || !ready || document.hidden)return;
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
function medals(book) {
  const games=Object.values(book);
  const played=games.filter(g=>g.confirmed).length;
  return [
    {name:"Primeiros passos",count:played,target:1,unit:"jogo jogado"},
    {name:"Créditos finais",count:games.filter(g=>g.stage==="Zerado").length,target:1,unit:"zerado"},
    {name:"Explorador",count:played,target:10,unit:"jogos jogados"},
    {name:"Crítico",count:games.filter(g=>g.rating>0).length,target:5,unit:"avaliações"},
    {name:"Veterano",count:games.filter(g=>g.stage==="Zerado").length,target:10,unit:"zerados"}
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
