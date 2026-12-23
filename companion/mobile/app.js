"use strict";
const el=id=>document.getElementById(id);
const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
const fold=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const date=ms=>new Date(ms).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});
function duration(seconds){
 const minutes=Math.floor(seconds/60);
 if(!minutes)return seconds+" s";
 return (minutes>=60?Math.floor(minutes/60)+" h ":"")+(minutes%60)+" min";
}
function text(tag,content,className){
 const node=document.createElement(tag);
 node.textContent=content;
 if(className)node.className=className;
 return node;
}

let me=null,games=[],byId=new Map(),favorites=new Set(),view="library",limit=24;
let activeGame=null,entryButton=null,manual=null,unlocked=false,writing=false,polling=false;
let generation=0,controller=new AbortController(),expiry;
const card=el("card");
const tabs=["library","favorites","history"];
let code=/^#pair=([0-9]{6})$/.exec(location.hash)?.[1]||"";
if(location.hash)history.replaceState(null,"",location.pathname);
const secure=window.isSecureContext;

function forget(){
 generation++;
 controller.abort();
 controller=new AbortController();
 clearTimeout(expiry);
 if(card.open)card.close();
 me=null;games=[];byId.clear();favorites.clear();
 activeGame=entryButton=manual=null;
 unlocked=writing=polling=false;
 view="library";limit=24;
 for(const id of ["private","logout","gate","retry","saves","confirm"])el(id).hidden=true;
 for(const id of ["who","device","owner","count","grid","recent","status","total","platform","franchise","system","game","feedback","roomState","confirm"])el(id).replaceChildren();
 el("search").value="";
 el("pair").reset();el("session").reset();
 el("saves").removeAttribute("href");
 el("star").setAttribute("aria-pressed","false");
}
function showPair(message=""){
 forget();
 el("gate").hidden=false;
 el("identity").hidden=true;
 el("pair").hidden=false;
 el("status").textContent=message;
 el("code").value=code;
 code="";
 el("connect").disabled=false;
}
function remember(data){
 me=data;
 favorites=new Set(data.favorites);
 clearTimeout(expiry);
 const expire=()=>{
  const left=me.expiresAt-Date.now();
  if(left>0)expiry=setTimeout(expire,Math.min(left,86400000));
  else showPair("O vínculo expirou. Peça outro código.");
 };
 expire();
}
function identify(data){
 code="";
 forget();
 remember(data);
 if(!me)return;
 el("gate").hidden=el("identity").hidden=el("logout").hidden=false;
 el("pair").hidden=true;
 el("who").textContent="É você, "+me.profile+"?";
 el("device").textContent=me.device+" · Vínculo até "+date(me.expiresAt);
 el("enter").disabled=false;
 el("enter").focus({preventScroll:true});
}
function problem(error){
 if(error.status===429)return "Muitas tentativas. Aguarde um minuto.";
 if(error.status===403)return "Abra o Bloom pelo endereço HTTPS da casa.";
 if(error.status===409)return "A sala mudou. Confira antes de tentar de novo.";
 if(error.status===400)return "Confira os dados e tente novamente.";
 return "Sem confirmação do servidor. Confira a rede e tente de novo.";
}
async function api(path,body){
 const headers={};
 if(me)headers["X-Bloom-Profile"]=me.profile;
 if(body)headers["Content-Type"]="application/json";
 const timeout=new AbortController();
 const signal=controller.signal;
 const abort=()=>timeout.abort();
 signal.addEventListener("abort",abort,{once:true});
 const timer=setTimeout(abort,12000);
 try{
  const response=await fetch("./api/"+path,{
   headers,method:body?"POST":"GET",body:body&&JSON.stringify(body),
   signal:timeout.signal,cache:"no-store",credentials:"same-origin",redirect:"error"
  });
  if(!response.ok)throw Object.assign(Error(),{status:response.status});
  if(response.status!==204)return await response.json();
 }finally{
  clearTimeout(timer);
  signal.removeEventListener("abort",abort);
 }
}
function unavailable(message){
 forget();
 el("status").textContent=message;
 el("retry").hidden=false;
}
async function loadIdentity(refresh=false){
 if(document.hidden||polling||writing)return;
 if(!secure){
  el("status").textContent="Para parear, abra o endereço HTTPS do Bloom na rede da casa.";
  return;
 }
 const epoch=generation;
 polling=true;
 try{
  const data=await api("me");
  if(epoch!==generation)return;
  if(!refresh||data.profile!==me?.profile||data.device!==me?.device)return identify(data);
  const changed=JSON.stringify([me.favorites,me.history])!==JSON.stringify([data.favorites,data.history]);
  remember(data);
  if(!me)return;
  if(unlocked&&changed)render();
  if(card.open)updateCard();
 }catch(error){
  if(epoch!==generation)return;
  if(error.status===401)showPair(refresh?"Acesso encerrado. Pareie de novo.":"");
  else unavailable(problem(error));
 }finally{
  if(epoch===generation)polling=false;
 }
}
el("retry").onclick=()=>loadIdentity();
el("code").onpaste=event=>{
 const digits=event.clipboardData?.getData("text/plain").replace(/[\s-]/g,"");
 if(!digits||!/^\d{6}$/.test(digits))return;
 event.preventDefault();
 el("code").value=digits;
};
el("pair").onsubmit=async event=>{
 event.preventDefault();
 if(writing)return;
 const epoch=generation;
 writing=el("connect").disabled=true;
 el("status").textContent="Conferindo o código…";
 try{
  const data=await api("pair",{name:el("name").value.trim(),code:el("code").value});
  if(epoch===generation)identify(data);
 }catch(error){
  if(epoch!==generation)return;
  writing=el("connect").disabled=false;
  el("status").textContent=error.status===400?"Confira o nome e o código. Se ele expirou, peça outro.":
   error.status===409?"Limite atingido. Peça para desvincular outro aparelho.":problem(error);
 }
};
el("logout").onclick=async()=>{
 if(writing||!confirm("Desvincular este aparelho? Você precisará de outro código para entrar."))return;
 const epoch=++generation;
 writing=true;
 try{
  await api("logout",{});
  if(epoch===generation)showPair("Aparelho desvinculado.");
 }catch(error){
  if(epoch!==generation)return;
  if(error.status===401)showPair("Acesso encerrado.");
  else unavailable("Não foi possível confirmar a saída. Reconecte para desvincular.");
 }
};
function options(id,first,values){
 const items=[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
 el(id).replaceChildren(new Option(first,""),...items.map(item=>new Option(item,item)));
}
el("enter").onclick=async()=>{
 if(!me||writing)return;
 const epoch=++generation;
 polling=false;
 writing=el("enter").disabled=true;
 el("status").textContent="Carregando sua biblioteca…";
 try{
  const list=await api("games");
  if(epoch!==generation)return;
  games=list.map(g=>({...g,query:fold([g.title,g.system,g.franchise].join(" "))}));
  byId=new Map(games.map(g=>[g.id,g]));
  options("platform","Todas",games.map(g=>g.system));
  options("franchise","Todas",games.map(g=>g.franchise));
  el("owner").textContent=me.profile;
  if(me.savesUrl&&/^https:\/\//i.test(me.savesUrl)){
   el("saves").href=me.savesUrl;el("saves").hidden=false;
  }
  el("gate").hidden=true;el("private").hidden=false;
  el("status").textContent="";
  unlocked=true;writing=false;
  render();
  window.scrollTo(0,0);
  el("title").focus({preventScroll:true});
 }catch(error){
  if(epoch!==generation)return;
  if(error.status===401)return showPair("Acesso encerrado.");
  writing=el("enter").disabled=false;
  el("status").textContent=problem(error);
 }
};

function matching(){
 const q=fold(el("search").value.trim());
 const platform=el("platform").value,franchise=el("franchise").value;
 return games.filter(g=>(!Number(el("minimum").value)||g.players>=Number(el("minimum").value))&&(view!=="favorites"||favorites.has(g.id))&&(!platform||g.system===platform)&&
  (!franchise||g.franchise===franchise)&&(!q||g.query.includes(q)));
}
function tile(g){
 const button=text("button","","tile");
 const art=text("span","","art");
 art.setAttribute("aria-hidden","true");
 art.dataset.color=String(Array.from(g.title).reduce((n,c)=>n+c.codePointAt(0),0)%5);
 art.append(text("b",g.title.slice(0,2).toUpperCase()));
 if(Number.isSafeInteger(g.art)&&g.art>0){
  const img=document.createElement("img");
  img.alt="";img.loading="lazy";img.onerror=()=>img.remove();
  img.src="./api/art/"+g.art;art.append(img);
 }
 button.append(art,text("strong",g.title),text("small",g.system));
 if(favorites.has(g.id)){
  const badge=text("span","","badge");badge.append(text("span","Favorito","sr"));button.append(badge);
 }
 button.dataset.id=g.id;
 button.onclick=()=>openGame(g,button);
 return button;
}
function renderGames(append=false){
 const matches=matching();
 const start=append?el("grid").childElementCount:0;
 if(!append)el("grid").replaceChildren();
 el("grid").append(...matches.slice(start,limit).map(tile));
 el("more").hidden=limit>=matches.length;
 const filtered=Boolean(Number(el("minimum").value)||el("search").value||el("franchise").value||el("platform").value);
 el("reset").hidden=!filtered;
 el("count").textContent=matches.length?matches.length.toLocaleString("pt-BR")+(matches.length===1?" jogo":" jogos"):
  filtered?"Sem resultados. Tente outro nome ou limpe os filtros.":view==="favorites"?"Abra um jogo e marque Favorito para vê-lo aqui.":"A biblioteca está vazia.";
 if(append)el("grid").children[start]?.focus();
}
function renderTimeline(){
 el("total").textContent="Tempo registrado · "+duration(me.totalSeconds);
 el("recent").replaceChildren();
 for(const h of me.history){
  const game=byId.get(h.gameId);
  const row=text(game?"button":"p","");
  row.append(text("strong",game?.title||"Jogo fora do catálogo"),text("small",date(h.at)+" · "+duration(h.seconds)));
  if(game){row.onclick=()=>openGame(game,row);row.dataset.id=game.id;}
  el("recent").append(row);
 }
 if(!me.history.length)el("recent").append(text("p","Abra um jogo para registrar o tempo da primeira partida."));
}
function render(){
 if(!unlocked)return;
 const active=document.activeElement;
 const index=[...el(view==="history"?"recent":"grid").children].indexOf(active);
 for(const id of tabs)el(id).setAttribute("aria-pressed",String(id===view));
 el("timeline").hidden=view!=="history";
 el("browse").hidden=view==="history";
 if(view==="history")renderTimeline();else renderGames();
 if(index>=0)focusNear(active.dataset.id,index);
}
function resetFilters(){
 el("minimum").value="0";
 el("search").value=el("platform").value=el("franchise").value="";
 limit=24;render();
}
for(const id of tabs)el(id).onclick=()=>{view=id;resetFilters();};
el("minimum").onchange=el("search").oninput=el("platform").onchange=el("franchise").onchange=()=>{limit=24;render();};
el("more").onclick=()=>{limit+=24;renderGames(true);};
el("reset").onclick=()=>{resetFilters();el("search").focus();};

function focusNear(id,index){
 const buttons=[...el(view==="history"?"recent":"grid").querySelectorAll("button")];
 (buttons.find(button=>button.dataset.id===id)||buttons[Math.min(index,buttons.length-1)]||el(view)).focus();
}
function updateCard(){
 el("star").setAttribute("aria-pressed",String(favorites.has(activeGame.id)));
 el("roomState").textContent=me.room.closed?"A sala está encerrada.":activeGame.system==="Xbox Series"?"Salve antes de voltar ao modo normal do Xbox. O console reinicia ao trocar de modo.":"A sugestão aparece na TV. O jogo é aberto manualmente.";
 for(const id of ["clear","enqueue","suggest"])el(id).disabled=me.room.closed;
}
function openGame(g,button){
 activeGame={...g};
 entryButton=[...button.parentElement.children].indexOf(button);
 manual=null;
 el("game").textContent=g.title;
 el("system").textContent=[g.system,g.franchise,g.players?g.players+" jog.":""].filter(Boolean).join(" · ");
 el("feedback").textContent="";
 el("minutes").value="";
 el("confirm").hidden=true;
 updateCard();card.showModal();card.scrollTop=0;
}
el("close").onclick=()=>card.close();
card.onclose=()=>{
 if(card.open)return;
 if(activeGame&&unlocked)focusNear(activeGame.id,entryButton);
 activeGame=entryButton=manual=null;
};
async function action(body,success){
 if(!activeGame||!me)return;
 if(writing){el("feedback").textContent="Aguarde a resposta anterior.";return;}
 const epoch=++generation;
 const selected=activeGame;
 polling=false;writing=true;
 el("feedback").textContent="Enviando…";
 try{
  const data=await api("action",body);
  if(epoch!==generation)return;
  if(data.profile!==me.profile)return identify(data);
  remember(data);
  if(!me)return;
  render();
  if(card.open)updateCard();
  if(card.open&&selected===activeGame){
   el("feedback").textContent=success;
   if(body.action==="session"&&manual===body){
    manual=null;el("minutes").value="";el("confirm").hidden=true;el("minutes").focus();
   }
  }
 }catch(error){
  if(epoch!==generation)return;
  if(error.status===401)return showPair("Acesso encerrado.");
  writing=false;
  if(card.open&&selected===activeGame){
   el("feedback").textContent=body.action==="clear"&&error.status===403
    ?"Só é possível retirar a sugestão deste aparelho.":problem(error);
  }
  if(error.status===409)await loadIdentity(true);
 }finally{if(epoch===generation)writing=false;}
}
el("star").onclick=()=>{
 const value=!favorites.has(activeGame.id);
 action({action:"favorite",gameId:activeGame.id,value},value?"Adicionado aos favoritos.":"Removido dos favoritos.");
};
for(const [id,message] of Object.entries({suggest:"Sugestão enviada à TV.",enqueue:"Jogo adicionado à fila.",clear:"Sugestão retirada."})){
 el(id).onclick=()=>action({action:id,...(id==="clear"?{}:{gameId:activeGame.id}),roomId:me.room.id,revision:me.room.revision,requestId:nonce()},message);
}
el("minutes").oninput=()=>{manual=null;el("confirm").hidden=true;};
el("session").onsubmit=event=>{
 event.preventDefault();
 const seconds=el("minutes").valueAsNumber*60;
 manual??={action:"session",seconds,gameId:activeGame.id,requestId:nonce()};
 el("confirm").textContent="Confirmar "+duration(seconds)+" em "+activeGame.title;
 el("confirm").hidden=false;el("confirm").focus();
};
el("confirm").onclick=()=>{if(manual)action(manual,"Tempo registrado no seu perfil.");};

// A sessão fica no cookie HttpOnly. Ao voltar, validar o vínculo antes de revelar qualquer jogo.
document.addEventListener("visibilitychange",()=>{
 if(document.hidden)forget();else loadIdentity();
});
window.addEventListener("pagehide",forget);
window.addEventListener("pageshow",event=>{if(event.persisted)loadIdentity();});
setInterval(()=>{if(me&&!document.hidden)loadIdentity(true);},15000);

if(secure&&"serviceWorker" in navigator){
 navigator.serviceWorker.register("./sw.js").catch(()=>{
  el("installHelp").textContent="Não foi possível preparar a instalação. Reabra o Bloom com a rede disponível.";
 });
 if(!matchMedia("(display-mode: standalone)").matches&&!navigator.standalone&&!navigator.userAgent.includes("BloomApp/"))el("installHelp").textContent="Para instalar, use o menu do navegador e escolha Adicionar à tela de início.";
}
window.addEventListener("beforeinstallprompt",event=>{
 event.preventDefault();
 el("installHelp").textContent="";
 el("install").hidden=false;
 el("install").onclick=()=>{event.prompt();el("install").hidden=true;};
});
window.addEventListener("appinstalled",()=>{el("install").hidden=true;el("installHelp").textContent="";});
loadIdentity();
