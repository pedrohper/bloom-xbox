"use strict";
const xboxNotice="Salve antes de voltar ao modo normal do Xbox. O console reinicia ao trocar de modo.";
const el=id=>document.getElementById(id);
const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
const player=localStorage.getItem("bloom-party-id")||nonce();
localStorage.setItem("bloom-party-id",player);
const sessionKey="party-session",inviteKey="party-invite",draftKey="party-draft";
function credentials(fragment){
 history.replaceState(null,"","/");
 if(fragment){
  sessionStorage.removeItem(sessionKey);
  sessionStorage.removeItem(inviteKey);
  if(fragment.startsWith("join=")){sessionStorage.setItem(inviteKey,fragment.slice(5));sessionStorage.removeItem(draftKey);}
  else return fragment;
 }
 return sessionStorage.getItem(sessionKey);
}
let host=credentials(location.hash.slice(1));
const invitation=sessionStorage.getItem(inviteKey);
function headers(){
 return {"X-Bloom-Player":player,...(host?{Authorization:"Bearer "+host}:invitation?{"X-Bloom-Invite":invitation}:{})};
}
let current,lastDetails,version=0,tvVersion=0,voteVersion=0,catalog=[],limit=15,ends=null;
function line(parent,text,fn,tag="p"){
 const node=document.createElement(fn?"button":tag);node.textContent=text;
 if(fn)node.onclick=fn;el(parent).append(node);return node;
}
function tick(){
 const left=ends===null?null:Math.max(0,Math.ceil((ends-performance.now())/1000));
 el("countdown").hidden=left===null;
 if(left===null)return;
 el("countdown").textContent=left?"Encerra em "+Math.floor(left/60)+":"+String(left%60).padStart(2,"0"):"Tempo esgotado.";
 if(!left)for(const button of el("options").children)button.disabled=true;
}
function markVote(){
 const vote=current.room
  ? current.poll.id+":"+current.room.myVote
  : localStorage.getItem("vote");
 Array.from(el("options").children).forEach((btn,i)=>{
  btn.setAttribute("aria-pressed",String(vote===current.poll.id+":"+i));
 });
}
function draw(s){
 const {poll,tally,room,...details}=s;
 const samePoll=current?.poll.id===poll.id&&current.poll.choices.length===poll.choices.length;
 current=s;
 el("panels").hidden=false;
 pairedDevices.allow(room);
 const organizer=room?!!room.host&&!room.closed:!!host;
 document.querySelectorAll(".host").forEach(n=>n.hidden=!organizer);
 el("openLibrary").hidden=!!room&&!organizer;
 if(el("openLibrary").hidden){
  el("library").hidden=true;
  el("openLibrary").textContent="Biblioteca";
  clearCatalog();
 }else loadCatalog();
 if(room)drawRoom(room);
 const canVote=!room||!room.closed&&(room.me||room.host);
 const total=tally.reduce((a,b)=>a+b,0);
 const summary=(poll.closed?"Encerrada":!canVote?"Votação em andamento":"Escolha um jogo. Você pode mudar de ideia.")+" · "+total+(total===1?" voto":" votos");
 if(el("votes").textContent!==summary)el("votes").textContent=summary;
 // Choices are fixed for the lifetime of a poll. Keep the focused button attached.
 if(!samePoll)el("options").replaceChildren();
 poll.choices.forEach((g,i)=>{
  const btn=el("options").children[i]||line("options","",()=>act("vote",i,poll.id));
  const label=g.title+" · "+g.system+" · "+tally[i];
  if(btn.textContent!==label)btn.textContent=label;
  btn.disabled=poll.closed||!canVote;
 });
 markVote();
 const key=JSON.stringify([details,organizer,room?.matchId]);
 if(key===lastDetails)return;
 lastDetails=key;
 const {t,teams,ranking,champions}=details;
 // The page may be newer than the running server. It sends champions when it knows these features.
 const updated=Array.isArray(champions);
 el("timing").hidden=el("history").hidden=!updated;
 el("bracket").replaceChildren();
 for(const pair of teams)line("bracket",pair);
 if(!t)line("bracket","Aguardando o primeiro torneio.");
 else{
  if(t.champion){
   line("bracket","Campeão · "+t.champion);
   if(organizer&&updated)line("bracket","Revanche",()=>act("rematch",null,t.id));
  }
  else{
   line("bracket","Rodada "+t.round+" · "+t.waiting.slice(0,2).join(" × "));
   if(organizer)t.waiting.slice(0,2).forEach((name,i)=>line("bracket",name+" venceu",()=>result("win",i,room?.matchId??t.id+":"+t.results.length,name)));
   if(t.waiting.length>2)line("bracket","A seguir · "+t.waiting.slice(2).join(" · "));
   if(t.next.length)line("bracket","Classificados · "+t.next.join(" · "));
  }
  for(const r of [...t.results].reverse())line("bracket",r.pair.join(" × ")+" → "+r.winner);
 }
 el("ranking").replaceChildren();
 for(const [name,n] of ranking)line("ranking",name+" · "+n,null,"li");
 if(!ranking.length)line("ranking","Sem partidas registradas.");
 el("champions").replaceChildren();
 for(const c of champions||[])line("champions",c.name+" · "+c.players+" participantes"+(c.at?" · "+new Date(c.at).toLocaleDateString("pt-BR"):""),null,"li");
 if(updated&&!champions.length)line("champions","O primeiro campeão aparecerá aqui.");
}
const platforms={xbox:"Xbox",switch:"Switch",android:"Android",phone:"Celular"};
const icons=Array.from("🐶🐱🦊🐼🐧🦁🐯🐸🐵🐮🐰🐨🐻🐙🦄🐝🐢🐬🐲🐘🐳🦀🦉🐥🐺🐴🐷🦋🐞🐟🦖🐹");
icons.forEach((icon,i)=>{line("icon",icon+" · "+(i+1),null,"option").value=String(i);});
let lastRoom="",archiveVersion=0;
function clearArchive(){
 archiveVersion++;
 el("pastScore").replaceChildren();
}
async function openArchive(id){
 clearArchive();
 const v=archiveVersion;
 line("pastScore","Buscando placar…");
 try{
  const response=await fetch("/archive/"+encodeURIComponent(id),{headers:headers()});
  if(!response.ok)throw Error();
  const data=await response.json();
  if(v!==archiveVersion||!host||!current?.room?.host||data.id!==id)return;
  clearArchive();
  line("pastScore","Placar de "+new Date(data.at).toLocaleString("pt-BR"),null,"h3");
  for(const [name,n] of data.ranking)line("pastScore",name+" · "+n);
  for(const event of data.history)line("pastScore",eventLabel(event));
  if(!data.ranking.length)line("pastScore","Sem partidas registradas.");
  line("pastScore","Fechar placar",clearArchive);
 }catch{
  if(v!==archiveVersion)return;
  clearArchive();
  line("pastScore","Não foi possível consultar esta sala.");
 }
}
function eventLabel(event){
 return [event.winner,event.game?.title,platforms[event.target],new Date(event.at).toLocaleString("pt-BR")].filter(Boolean).join(" · ");
}
function drawRoom(room){
 const {members,closed,queue,history,archives=[],target,invite}=room;
 const manage=room.host&&!closed;
 const invalid=invitation&&room.invited===false;
 const me=members.find(m=>m.id===room.me);
 el("room").hidden=false;
 el("roomName").textContent=(closed?"Sala encerrada":"Sala da casa")+" · "+room.id.slice(0,6);
 el("destination").textContent=closed?"":room.game?.system==="Xbox Series"?xboxNotice:target==="switch"?"Abra o jogo no Switch. Sua sala continua aqui.":"Em uso · "+platforms[target];
 el("identity").textContent=closed?"":manage?"Você organiza esta sala.":me?"Jogando como "+me.name:invalid?"Peça um novo convite a quem organiza.":invitation?"Escolha um nome para participar.":"Para jogar e votar, peça o link da sala a quem organiza.";
 el("joinBox").hidden=closed||!manage&&(!invitation||invalid||!!me);
 el("join").textContent=manage?"Adicionar jogador local":"Entrar na turma";
 el("manage").hidden=!manage;
 el("invite").value=manage&&invite?location.origin+"/#join="+invite:"";
 el("copy").disabled=!el("invite").value;
 el("roster").hidden=!manage||members.length<2;
 el("reopen").hidden=!closed||!room.host;
 el("draw").hidden=!manage||!current.poll.closed||!!room.drawn;
 el("undo").hidden=!manage||!room.undoable;
 el("upcoming").hidden=closed;
 el("next").hidden=!manage||!queue.length;
 el("mode").hidden=!manage;
 el("results").hidden=!history.length;
 el("past").hidden=!archives.length;
 if(!archives.length)clearArchive();
 if(draft&&(!manage||draft.roomId!==room.id))saveDraft(null);
 restoreDraft(room);
 const key=JSON.stringify([members,queue,history,archives,manage,room.me]);
 if(lastRoom===key)return;
 lastRoom=key;
 for(const id of ["members","queue","events","archives"])el(id).replaceChildren();
 for(const m of members){
  line("members",icons[m.icon]+" "+m.name+(m.id===room.me?" · Você":""));
  if(manage){
   line("members","Ponto para "+m.name,()=>result("point",m.id,null,m.name));
   line("members","Remover "+m.name,()=>confirm("Remover "+m.name+" da sala?")&&act("kick",m.id));
  }
 }
 if(!members.length&&!closed)line("members","Aguardando jogadores.");
 queue.forEach(({id,game},i)=>{
  line("queue",(i+1)+". "+game.title+" · "+game.system);
  if(!manage)return;
  if(i)line("queue","Subir "+game.title,()=>act("up",id));
  line("queue","Retirar "+game.title,()=>act("remove",id));
 });
 if(!queue.length)line("queue",manage?"Escolha jogos na Biblioteca ou sorteie o resultado da votação.":"Aguardando os próximos jogos.");
 for(const event of history)line("events",eventLabel(event),null,"li");
 for(const a of archives){
  const label=[a.champion||"Sem campeão",a.results+(a.results===1?" partida":" partidas"),new Date(a.at).toLocaleString("pt-BR")].join(" · ");
  line("archives",label,()=>openArchive(a.id));
 }
}
el("join").onclick=()=>act(current.room.host?"add":"join",{name:el("nickname").value.trim(),icon:Number(el("icon").value)});
let roster=[];
el("roster").onclick=()=>{
 roster=current.room.members.map(m=>m.name);
 el("names").value=roster.join(", ");
};
el("copy").onclick=async()=>{
 const field=el("invite");
 try{
  await navigator.clipboard.writeText(field.value);
  el("notice").textContent="Convite copiado.";
 }catch{
  field.focus();field.select();el("notice").textContent="Copie o link selecionado.";
 }
};
el("draw").onclick=()=>act("draw",null,current.poll.id);
el("next").onclick=()=>confirm("Sugerir "+current.room.queue[0].game.title+" na TV e retirar da fila?")&&act("next",current.room.queue[0].id);
el("transfer").onclick=()=>{
 const target=el("device").value;
 return confirm("Continuar no "+platforms[target]+" com o mesmo placar? O jogo deve ser aberto manualmente.")&&act("transfer",target);
};
el("reopen").onclick=()=>act("reopen");
for(const [action,text] of Object.entries({
 undo:"Desfazer o último resultado?",end:"Encerrar a sala e invalidar os convites?",
 rotate:"Invalidar o convite anterior e gerar um novo?",revoke:"Desconectar todos os organizadores, inclusive você?"
}))el(action).onclick=()=>confirm(text)&&act(action);

let draft=null,submitting=false;
el("draft").hidden=true;
function saveDraft(item){
 draft=item;el("draft").hidden=!item;
 if(!item){el("pending").textContent="";sessionStorage.removeItem(draftKey);return;}
 sessionStorage.setItem(draftKey,JSON.stringify(item));
 el("pending").textContent="Ainda não enviado ou sem confirmação · "+item.name+". Confira o placar antes de reenviar.";
}
function restoreDraft(room){
 if(draft||!room.host||room.closed)return;
 try{
  const stored=JSON.parse(sessionStorage.getItem(draftKey));
  if(stored?.roomId===room.id&&["point","win"].includes(stored.action))saveDraft(stored);
  else if(stored)saveDraft(null);
 }catch{saveDraft(null);}
}
function result(action,value,id,name){
 if(!current.room)return act(action,value,id);
 if(draft||submitting){el("notice").textContent="Revise o resultado pendente primeiro.";return;}
 return submitResult({action,value,id,name,roomId:current.room.id,requestId:nonce()});
}
async function submitResult(item){
 if(submitting||!item||!current?.room?.host||item.roomId!==current.room.id)return;
 const {action,value,id,name,requestId}=item;
 const points=current.ranking.find(([n])=>n===name)?.[1]||0;
 if(!confirm("Registrar vitória de "+name+"? Placar após a vitória · "+name+" · "+(points+1)))return;
 submitting=true;el("retry").disabled=el("discard").disabled=true;
 saveDraft(item);
 el("pending").textContent="Enviando resultado de "+name+"…";
 try{
  const ok=await act(action,value,id,requestId);
  if(draft===item)saveDraft(ok?null:item);
 }finally{submitting=false;el("retry").disabled=el("discard").disabled=false;}
}
el("retry").onclick=()=>submitResult(draft);
el("discard").onclick=()=>saveDraft(null);

let lastSeen="",pairing=false,polling=false;
function revokeSession(){
 pairedDevices.allow(null);
 clearArchive();
 el("past").hidden=true;
 el("archives").replaceChildren();
 lastRoom="";
 host=null;
 sessionStorage.removeItem(sessionKey);
 clearCatalog();
 el("invite").value="";
 el("manage").hidden=el("openLibrary").hidden=el("library").hidden=true;
 document.querySelectorAll(".host").forEach(n=>n.hidden=true);
}
async function request(action,body){
 const options={headers:headers()};
 if(typeof AbortSignal!=="undefined"&&AbortSignal.timeout)options.signal=AbortSignal.timeout(9000);
 if(action){
  options.headers["Content-Type"]="application/json";
  options.method="POST";
  options.body=JSON.stringify({action,player,...body});
 }
 const r=await fetch(action?"/action":"/state",options);
 const data=await r.json();
 if(!r.ok)throw Object.assign(Error(data.error||"Falha ao atualizar."),{status:r.status||400});
 return data;
}
async function pair(){
 pairing=true;
 try{
  const {token}=await request("pair");
  if(!token)throw Error("Pareamento indisponível.");
  sessionStorage.setItem(sessionKey,token);
  host=token;
  return await request();
 }finally{pairing=false;}
}
async function act(action,value,id,requestId=nonce()){
 if(pairing||!action&&polling)return false;
 if(!action)polling=true;
 const v=++version,room=current?.room;
 // Polling may supersede the snapshot, but only a later action of the same kind supersedes its confirmation.
 if(action==="select")tvVersion=v;
 if(action==="vote")voteVersion=v;
 const body={value,id,...(room?{roomId:room.id,revision:room.revision,requestId}:{})};
 try{
  if(action==="poll")body.players=Number(el("pollPlayers").value)||2;
  let data=await request(action,body);
  if(!action&&data.room?.pairRequired&&host)data=await pair();
  if(action==="revoke"){
   revokeSession();
   el("notice").textContent="Sessões encerradas. Use o QR do anfitrião para organizar novamente.";
   await act();
   return true;
  }
  const {remaining=null,...s}=data;
  if(action==="vote"&&v===voteVersion&&current.poll.id===id){
   if(!current.room)localStorage.setItem("vote",id+":"+value);
   if(v!==version)markVote();
  }
  if(action==="select"&&v===tvVersion){
   const game=room?catalog.find(g=>g.id===value):catalog[value];
   el("tvStatus").textContent=value===null?"Seleção removida.":game?.system==="Xbox Series"?game.title+" · "+xboxNotice:(game?.title||"Jogo")+" · Disponível por 10 minutos em Festa → Placar e votação.";
   clearTimeout(tvTimer);
   tvTimer=setTimeout(()=>{el("tvStatus").textContent="";},value===null?4000:600000);
  }
  if(action==="enqueue")el("tvStatus").textContent=(catalog.find(g=>g.id===value)?.title||"Jogo")+" entrou na fila.";
  if(action==="join"||action==="add")el("nickname").value="";
  if(action)el("notice").textContent="";
  const sameRoom=s.room&&current?.room?.id===s.room.id;
  if(sameRoom?s.room.revision>=current.room.revision:v===version){
   if(s.room?.host&&!host)return false;
   if(host&&s.room&&!s.room.host){
    revokeSession();
    el("notice").textContent="Sessão expirada. Leia o QR do anfitrião novamente.";
   }
   el("transfer").disabled=false;
   if(el("notice").textContent==="Confira a rede da casa.")el("notice").textContent="";
   lastSeen=new Date().toLocaleTimeString("pt-BR");
   el("connection").textContent=s.room?"Conectado · "+lastSeen:"";
   ends=remaining===null?null:performance.now()+remaining;
   if(action||JSON.stringify(s)!==JSON.stringify(current))draw(s);
   tick();
  }
  return true;
 }catch(e){
  if(action==="select"){
   if(v!==tvVersion)return false;
   clearTimeout(tvTimer);el("tvStatus").textContent=e.message;
  }else if(action!=="vote"||v===voteVersion){
   el("notice").textContent=e.status?e.message:"Confira a rede da casa.";
  }
  if(!e.status)el("transfer").disabled=true;
  if(!e.status)el("connection").textContent="Reconectando… "+(lastSeen?"Último placar às "+lastSeen:"Confira se o celular está no Wi-Fi da casa.");
  if(e.status===403&&host){
   revokeSession();
   el("notice").textContent="Acesso encerrado. Leia o QR do anfitrião novamente.";
  }
  if(action&&e.status===409){
   el("notice").textContent=e.message+" Confira a sala antes de tentar novamente.";
   await act();
  }
  return false;
 }finally{if(!action)polling=false;}
}


const names=()=>roster.length&&el("names").value===roster.join(", ")?roster:el("names").value.split(",").map(n=>n.trim()).filter(Boolean);
el("new").onclick=()=>act("poll",Number(el("seconds").value));el("close").onclick=()=>act("close");
el("start").onclick=()=>act("start",names());el("teams").onclick=()=>act("teams",names());
el("pairs").onclick=()=>act("start",current.teams);
let featured=true,tvTimer,queueMode=false;
const fold=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
function search(){
 const term=fold(el("search").value),system=el("system").value;
 const minimum=Number(el("minimum").value);
 const found=catalog.filter(g=>(!minimum||g.players>=minimum)&&(!featured||g.art)&&(!system||system===g.system)&&fold(g.title+" "+g.system).includes(term));
 if(featured)found.sort((a,b)=>a.art-b.art);
 el("featured").setAttribute("aria-pressed",String(featured));
 el("everything").setAttribute("aria-pressed",String(!featured));
 releaseCovers();
 el("games").replaceChildren();
 el("games").className=featured?"squares":"";
 el("count").textContent=found.length?(found.length===1?"1 jogo":found.length.toLocaleString("pt-BR")+" jogos")+(host?(queueMode?" · Toque para adicionar à fila":" · Toque para enviar à TV"):""):"Nenhum jogo encontrado.";
 for(const g of found.slice(0,limit)){
   const card=line("games","",host?()=>act(queueMode?"enqueue":"select",current.room?g.id:catalog.indexOf(g)):null,"article");
   if(featured && g.art){
     const img=document.createElement("img");
     img.loading="lazy";img.alt="";
     if(current.room)loadCover(img,g.art,coverVersion);else img.src="/art/"+g.art;
     img.onerror=()=>img.remove();card.append(img);
   }
   const title=document.createElement("strong"),sub=document.createElement("small");
   title.textContent=g.title;sub.textContent=g.system+(g.players?" · "+g.players+"P":"");card.append(title);card.append(sub);
 }
 el("more").hidden=limit>=found.length;
}
function resetList(){limit=15;search();}
el("openLibrary").onclick=()=>{
 const open=el("library").hidden;
 el("library").hidden=!open;
 el("openLibrary").textContent=open?"Voltar à festa":"Biblioteca";
 window.scrollTo(0,0);
};
el("clearTV").onclick=()=>act("select",null);
el("featured").onclick=()=>{featured=true;resetList();};
el("everything").onclick=()=>{featured=false;resetList();};
el("search").oninput=resetList;
el("minimum").onchange=el("system").onchange=()=>{
 if(el("system").value==="Xbox Series" || Number(el("minimum").value))featured=false;
 resetList();
};
el("more").onclick=()=>{limit+=15;search();};
let loaded=false,coverVersion=0,catalogVersion=0;
const urls=new Set();
function releaseCovers(){
 coverVersion++;
 for(const url of urls)URL.revokeObjectURL(url);
 urls.clear();
}
async function loadCover(img,id,version){
 try{
  const r=await fetch("/art/"+id,{headers:headers()});
  if(!r.ok)throw Error();
  const blob=await r.blob();
  if(version!==coverVersion)return;
  img.src=URL.createObjectURL(blob);urls.add(img.src);
 }catch{img.remove();}
}
function clearCatalog(){
 if(!loaded)return;
 catalogVersion++;loaded=false;catalog=[];queueMode=false;
 releaseCovers();el("games").replaceChildren();
 el("system").replaceChildren();el("tvStatus").textContent="";
}
async function loadCatalog(){
 if(loaded)return;
 loaded=true;
 const generation=++catalogVersion;
 try{
  const r=await fetch("/games",{headers:headers()});
  if(!r.ok)throw Error();
  const g=await r.json();
  if(generation!==catalogVersion)return;
  catalog=g;featured=g.some(item=>item.art);el("featured").hidden=!featured;
  el("system").replaceChildren();
  for(const sys of ["",...new Set(g.map(item=>item.system))].sort()){
   const option=document.createElement("option");option.value=sys;option.textContent=sys||"Todas as plataformas";el("system").append(option);
  }
  search();
 }catch{
  if(generation!==catalogVersion)return;
  loaded=false;el("count").textContent="Catálogo indisponível.";
 }
}
function mode(queue){
 queueMode=queue;
 el("direct").setAttribute("aria-pressed",String(!queue));
 el("enqueue").setAttribute("aria-pressed",String(queue));
 search();
}
el("direct").onclick=()=>mode(false);
el("enqueue").onclick=()=>mode(true);
// O código não faz parte da sala, da URL da Festa ou do armazenamento da aba.
const pairedDevices=(()=>{
 const panel=el("devicesPanel"),profile=el("mobileProfile"),create=el("createCode"),cancel=el("cancelCode");
 const list=el("deviceList"),message=el("deviceMessage"),reload=el("reloadDevices");
 let version=0,reading=false,writing=false,active=false,expiry=0,previousList="",previousProfiles="";
 function allowed(room){
  return !!host&&room?.host===true&&room.mobile===true;
 }
 function visible(){
  return !document.hidden&&!panel.hidden&&panel.open&&allowed(current?.room);
 }
 function syncButtons(){
  create.disabled=writing||active||!profile.value;
  profile.disabled=writing||active||!profile.children.length;
  cancel.hidden=!active;
  cancel.disabled=reload.disabled=writing;
 }
 function clearCode(){
  expiry=0;
  el("codeBox").hidden=true;
  for(const id of ["pairTime","pairCode","pairOwner"])el(id).textContent="";
  el("pairQR").hidden=true;
  el("pairQR").removeAttribute("src");
  el("pairLink").removeAttribute("href");
 }
 function reset(){
  version++;
  active=reading=writing=false;
  clearCode();
  list.replaceChildren();
  profile.replaceChildren();
  profile.value=previousList=previousProfiles=message.textContent="";
  syncButtons();
 }
 function allow(room){
  panel.hidden=!allowed(room);
  if(panel.hidden){panel.open=false;reset();}
 }
 function retireCode(text){
  const restore=[el("pairCode"),el("pairLink"),cancel].includes(document.activeElement);
  clearCode();
  active=false;
  message.textContent=text;
  syncButtons();
  if(restore&&visible())create.focus();
 }
 function countdown(){
  if(!expiry)return;
  const seconds=Math.ceil((expiry-Date.now())/1000);
  if(seconds<=0){
   retireCode("O código expirou. Gere outro para continuar.");
   return;
  }
  el("pairTime").textContent="Expira em "+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
 }
 function showCode({code,expiresAt,qr},name){
  if(typeof code!=="string"||!/^\d{6}$/.test(code)||!Number.isFinite(expiresAt))throw Error();
  clearCode();
  active=true;expiry=expiresAt;
  el("pairOwner").textContent="Código de "+name;
  el("pairCode").textContent=code;
  el("pairLink").href=location.origin+"/mobile/#pair="+code;
  if(typeof qr==="string"&&qr.startsWith("data:image/svg+xml;base64,")){
   el("pairQR").src=qr;
   el("pairQR").hidden=false;
  }
  el("codeBox").hidden=false;
  countdown();
  if(expiry){
   message.textContent=el("pairQR").hidden?"Código pronto. Digite os seis números no celular.":"Código pronto. Leia o QR ou digite os seis números no celular.";
   el("pairCode").focus();
  }
 }
 function showDevices(data){
  const profiles=JSON.stringify(data.profiles),devices=JSON.stringify(data.devices);
  if(profiles!==previousProfiles){
   previousProfiles=profiles;
   profile.replaceChildren();
   for(const name of data.profiles)line("mobileProfile",name,null,"option").value=name;
   profile.value=data.profiles[0]||"";
  }
  const wasActive=active;
  active=data.active===true;
  if(!active&&wasActive){
   retireCode("O código já foi usado ou perdeu a validade.");
  }else if(active&&!expiry)message.textContent="Há um código ativo. Cancele para gerar outro.";
  syncButtons();
  if(devices===previousList)return;
  previousList=devices;
  const hadFocus=Array.from(list.children).includes(document.activeElement);
  list.replaceChildren();
  for(const device of data.devices){
   const name=device.name+" · "+device.profile;
   line("deviceList","Acesso até "+new Date(device.expiresAt).toLocaleString("pt-BR"));
   line("deviceList","Revogar acesso de "+name,()=>{
    if(!writing&&visible()&&confirm("Desvincular "+name+"? O celular perderá o acesso à biblioteca."))
     return requestDevice("revoke",{id:device.id});
   });
  }
  if(!data.devices.length)line("deviceList","Nenhum celular vinculado.");
  if(hadFocus)reload.focus();
 }
 async function requestDevice(endpoint,body){
  if(!visible()||writing||(!body&&reading))return;
  const write=!!body;
  // Uma leitura iniciada antes de uma alteração não pode restaurar a lista antiga.
  const id=++version;
  reading=!write;writing=write;
  if(write)message.textContent="Atualizando…";
  syncButtons();
  const options={headers:{Authorization:"Bearer "+host},cache:"no-store",mode:"same-origin",redirect:"error"};
  if(typeof AbortSignal!=="undefined"&&AbortSignal.timeout)options.signal=AbortSignal.timeout(9000);
  if(write){
   options.method="POST";
   options.headers["Content-Type"]="application/json";
   options.body=JSON.stringify(body);
  }
  let refresh=false;
  try{
   const response=await fetch("/mobile/api/"+endpoint,options);
   if(id!==version||!visible())return;
   if(response.status===401||response.status===403){
    revokeSession();
    el("notice").textContent="Acesso encerrado. Leia o QR do anfitrião novamente.";
    return;
   }
   if(!response.ok)throw Error();
   const data=response.status===204?null:await response.json();
   if(id!==version||!visible())return;
   if(endpoint==="devices")showDevices(data);
   else if(endpoint==="code")showCode(data,body.profile);
   else{
    if(endpoint==="cancel"){
     clearCode();active=false;message.textContent="Código cancelado.";
    }else message.textContent="Acesso revogado.";
    refresh=true;
   }
  }catch{
   if(id!==version||!visible())return;
   if(write||!message.textContent)message.textContent="Não foi possível confirmar. Confira a conexão e atualize os aparelhos.";
  }finally{
   if(id===version){
    reading=writing=false;
    syncButtons();
    if(refresh){
     (endpoint==="cancel"?create:reload).focus();
     await requestDevice("devices");
    }
   }
  }
 }
 const refresh=()=>requestDevice("devices");
 panel.ontoggle=()=>panel.open?refresh():reset();
 create.onclick=()=>{if(!create.disabled)return requestDevice("code",{profile:profile.value});};
 cancel.onclick=()=>{if(active)return requestDevice("cancel",{});};
 reload.onclick=()=>{message.textContent="";return refresh();};
 document.addEventListener?.("visibilitychange",()=>{
  if(document.hidden){panel.open=false;reset();}
 });
 allow(null);
 return {allow,refresh,countdown};
})();
act();
setInterval(()=>{if(!document.hidden){act();pairedDevices.refresh();}},3000);
setInterval(()=>{tick();pairedDevices.countdown();},500);
