"use strict";
const el=id=>document.getElementById(id);
const host=location.hash.slice(1);
history.replaceState(null,"","/");
if(host)document.querySelectorAll(".host").forEach(n=>n.hidden=false);
let player=localStorage.getItem("bloom-party-id");
if(!player){
 player=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
 localStorage.setItem("bloom-party-id",player);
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
 const vote=localStorage.getItem("vote");
 Array.from(el("options").children).forEach((btn,i)=>{
  btn.setAttribute("aria-pressed",String(vote===current.poll.id+":"+i));
 });
}
function draw(s){
 const {poll,tally,...details}=s;
 const samePoll=current?.poll.id===poll.id;
 current=s;
 const total=tally.reduce((a,b)=>a+b,0);
 const summary=(poll.closed?"Encerrada":"Escolha um jogo. Você pode mudar de ideia.")+" · "+total+(total===1?" voto":" votos");
 if(el("votes").textContent!==summary)el("votes").textContent=summary;
 // Choices are fixed for the lifetime of a poll. Keep the focused button attached.
 if(!samePoll)el("options").replaceChildren();
 poll.choices.forEach((g,i)=>{
  const btn=el("options").children[i]||line("options","",()=>act("vote",i,poll.id));
  const label=g.title+" · "+g.system+" · "+tally[i];
  if(btn.textContent!==label)btn.textContent=label;
  btn.disabled=poll.closed;
 });
 markVote();
 const key=JSON.stringify(details);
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
   if(host&&updated)line("bracket","Revanche",()=>act("rematch",null,t.id));
  }
  else{
   line("bracket","Rodada "+t.round+" · "+t.waiting.slice(0,2).join(" × "));
   if(host)t.waiting.slice(0,2).forEach((name,i)=>line("bracket",name+" venceu",()=>act("win",i,t.id+":"+t.results.length)));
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
async function act(action,value,id){
 const v=++version;
 // Polling may supersede the snapshot, but only a later action of the same kind supersedes its confirmation.
 if(action==="select")tvVersion=v;
 if(action==="vote")voteVersion=v;
 try{
  const r=await fetch(action?"/action":"/state",action?{method:"POST",headers:{"Content-Type":"application/json",...(host?{Authorization:"Bearer "+host}:{})},body:JSON.stringify({action,value,id,player})}:{});
  const {remaining=null,...s}=await r.json();
  if(!r.ok)throw Error(s.error||"Falha ao atualizar.");
  if(action==="vote"&&v===voteVersion&&current.poll.id===id){
   localStorage.setItem("vote",id+":"+value);
   if(v!==version)markVote();
  }
  if(action==="select"&&v===tvVersion){
   el("tvStatus").textContent=value===null?"Seleção removida.":catalog[value].title+" · Disponível por 10 minutos em Festa → Placar e votação.";
   clearTimeout(tvTimer);
   tvTimer=setTimeout(()=>{el("tvStatus").textContent="";},value===null?4000:600000);
  }
  if(v===version){
   el("notice").textContent="";ends=remaining===null?null:performance.now()+remaining;
   if(action||JSON.stringify(s)!==JSON.stringify(current))draw(s);
   tick();
  }
 }catch(e){
  if(action==="select"){
   if(v!==tvVersion)return;
   clearTimeout(tvTimer);
   el("tvStatus").textContent=e.message;
  }else if(action!=="vote"||v===voteVersion){
   el("notice").textContent=e.message;
  }
 }
}
const names=()=>el("names").value.split(",").map(n=>n.trim()).filter(Boolean);
el("new").onclick=()=>act("poll",Number(el("seconds").value));el("close").onclick=()=>act("close");
el("start").onclick=()=>act("start",names());el("teams").onclick=()=>act("teams",names());
el("pairs").onclick=()=>act("start",current.teams);
let featured=true,tvTimer;
const fold=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
function search(){
 const term=fold(el("search").value),system=el("system").value;
 const found=catalog.filter(g=>(!featured||g.art)&&(!system||system===g.system)&&fold(g.title+" "+g.system).includes(term));
 if(featured)found.sort((a,b)=>a.art-b.art);
 el("featured").setAttribute("aria-pressed",String(featured));
 el("everything").setAttribute("aria-pressed",String(!featured));
 el("games").replaceChildren();
 el("games").className=featured?"squares":"";
 el("count").textContent=found.length?(found.length===1?"1 jogo":found.length.toLocaleString("pt-BR")+" jogos")+(host?" · Toque para enviar à TV":""):"Nenhum jogo encontrado.";
 for(const g of found.slice(0,limit)){
   const card=line("games","",host?()=>act("select",catalog.indexOf(g)):null,"article");
   if(featured && g.art){
     const img=document.createElement("img");
     img.loading="lazy";img.alt="";img.src="/art/"+g.art;
     img.onerror=()=>img.remove();card.append(img);
   }
   const title=document.createElement("strong"),sub=document.createElement("small");
   title.textContent=g.title;sub.textContent=g.system;card.append(title);card.append(sub);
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
el("search").oninput=el("system").onchange=resetList;
el("more").onclick=()=>{limit+=15;search();};
fetch("/games").then(r=>r.json()).then(g=>{
 catalog=g;featured=g.some(item=>item.art);el("featured").hidden=!featured;
 for(const sys of [...new Set(g.map(item=>item.system))].sort()){
   const option=document.createElement("option");option.textContent=option.value=sys;el("system").append(option);
 }
 search();
}).catch(()=>line("games","Catálogo indisponível."));
act();setInterval(()=>{if(!document.hidden)act();},3000);setInterval(tick,500);
