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
let current,version=0,catalog=[],limit=15,ends=null;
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
function draw(s){
 const {poll,tally,t,teams,ranking,champions}=s;
 current=s;
 // The page may be newer than the running server. It sends champions when it knows these features.
 const updated=Array.isArray(champions);
 el("timing").hidden=el("history").hidden=!updated;
 el("votes").textContent=(poll.closed?"Encerrada":"Escolha um jogo. Você pode mudar de ideia.")+" · "+tally.reduce((a,b)=>a+b,0)+" votos";
 el("options").replaceChildren();
 poll.choices.forEach((g,i)=>{
  const btn=line("options",g.title+" · "+g.system+" · "+tally[i],()=>act("vote",i,poll.id));
  btn.disabled=poll.closed;
  btn.setAttribute("aria-pressed",String(localStorage.getItem("vote")===poll.id+":"+i));
 });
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
 try{
  const r=await fetch(action?"/action":"/state",action?{method:"POST",headers:{"Content-Type":"application/json",...(host?{Authorization:"Bearer "+host}:{})},body:JSON.stringify({action,value,id,player})}:{});
  const {remaining=null,...s}=await r.json();
  if(!r.ok)throw Error(s.error||"Falha ao atualizar.");
  if(action==="vote")localStorage.setItem("vote",id+":"+value);
  if(v===version){
   el("notice").textContent=action==="select"?"Seleção atualizada. Na TV, abra Festa e escolha Placar e votação.":"";ends=remaining===null?null:performance.now()+remaining;
   if(action||JSON.stringify(s)!==JSON.stringify(current))draw(s);
   tick();
  }
 }catch(e){el("notice").textContent=e.message;}
}
const names=()=>el("names").value.split(",").map(n=>n.trim()).filter(Boolean);
el("new").onclick=()=>act("poll",Number(el("seconds").value));el("close").onclick=()=>act("close");
el("start").onclick=()=>act("start",names());el("teams").onclick=()=>act("teams",names());
el("pairs").onclick=()=>act("start",current.teams);
function search(){
 const found=catalog.filter(g=>(g.title+" "+g.system).toLowerCase().includes(el("search").value.trim().toLowerCase()));
 el("games").replaceChildren();
 if(host)line("games","Limpar seleção da TV",()=>act("select",null));
 for(const g of found.slice(0,limit))line("games",g.title+" · "+g.system+(host?" · Enviar à TV":""),host?()=>act("select",catalog.indexOf(g)):null);
 el("more").hidden=limit>=found.length;
 if(!found.length)line("games","Nenhum jogo encontrado.");
}
el("search").oninput=()=>{limit=15;search();};el("more").onclick=()=>{limit+=15;search();};
fetch("/games").then(r=>r.json()).then(g=>{catalog=g;search();}).catch(()=>line("games","Catálogo indisponível."));
act();setInterval(()=>{if(!document.hidden)act();},3000);setInterval(tick,500);
