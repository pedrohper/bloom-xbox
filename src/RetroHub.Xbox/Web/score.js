"use strict";

// The console only reads the house scoreboard. It never stores the room on the SSD.
let live=null,connectedParty=false,lastPartyUpdate="";
const previousRooms=new Set();
const devices={xbox:"Xbox",switch:"Switch",android:"Android",phone:"Celular"};
function resetPartyScreen(){
  live=null;
  lastPartyUpdate="";
  connectedParty=false;
  previousRooms.clear();
}
function validScreen(s){
  const game=g=>typeof g?.title==="string";
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  if(!Array.isArray(s?.poll?.choices)||!s.poll.choices.every(game)||!Array.isArray(s.tally)||!s.tally.every(count)||
    !Array.isArray(s.ranking)||!s.ranking.every(pair=>Array.isArray(pair)&&typeof pair[0]==="string"&&count(pair[1]))||
    (s.t?.waiting!=null&&!Array.isArray(s.t.waiting)))return false;
  const r=s.room;
  if(!r)return !live?.room; // Legacy server
  return typeof r.id==="string" && !!r.id && Number.isSafeInteger(r.revision) && r.revision>=0 &&
    typeof r.closed==="boolean" && Object.hasOwn(devices,r.target) &&
    Array.isArray(r.members) && r.members.every(m=>typeof m?.name==="string") &&
    Array.isArray(r.queue) && r.queue.every(q=>game(q?.game)) &&
    Array.isArray(r.history) && r.history.every(h=>typeof h?.winner==="string"&&Number.isFinite(h.at));
}
function screenStatus(){
  const status=connectedParty?"Conectado":"Reconectando…";
  return lastPartyUpdate?status+" · Última atualização "+lastPartyUpdate:status;
}
function receivePartyScreen(next){
  const state=trail.at(-1);
  let changed=false;
  if(validScreen(next)){
    const room=next.room, old=live?.room;
    if(room && (previousRooms.has(room.id) || (old?.id===room.id && room.revision<old.revision)))return;
    connectedParty=true;
    if(old && old.id!==room.id)previousRooms.add(old.id);
    if(state?.kind==="score" && (room?.id!==old?.id || room?.closed)){
      state.tab=0;state.index=0;
    }else if(state?.kind==="score"){
      state.restoreKey=state.actions[state.index]?.key;
    }
    changed=JSON.stringify(live)!==JSON.stringify(next);
    live=next;
    lastPartyUpdate=new Date().toLocaleTimeString("pt-BR");
  }else connectedParty=false;
  if(state?.kind==="network" || (state?.kind==="score" && changed))renderPanel();
  else if(state?.kind==="score")panel().querySelector(".plus-head small").textContent=screenStatus();
  if(state?.kind==="score")delete state.restoreKey;
}
function drawScore(state,actions,title,text){
  const room=live?.room;
  const tab=room && !room.closed ? state.tab||0 : 0;
  title("Festa · "+["Jogos","Placar","Histórico"][tab],screenStatus());
  const retry=()=>actions.push({name:"Atualizar placar",action:pollPanel});
  if(!live)return retry();
  if(room?.closed){
    text("Sala encerrada. Peça um novo convite ao anfitrião.");
    return retry();
  }
  if(room)text("Destino · "+devices[room.target]);
  text(live.t?.champion?"Campeão · "+live.t.champion:live.t?.waiting?.slice(0,2).join(" × ")||"Sem torneio em andamento");
  for(const [name,count] of live.ranking.slice(0,3))text(name+" · "+count+(count===1?" vitória":" vitórias"));
  text(live.poll.closed?"Votação encerrada":"Votação aberta");
  const history=[...(room?.history||[])].sort((a,b)=>b.at-a.at);
  const latest=history[0];
  if(latest)text("Última · "+latest.winner+(latest.game?.title?" · "+latest.game.title:""));
  if(tab===1){
    const points=new Map(live.ranking);
    for(const m of room.members)if(!points.has(m.name))points.set(m.name,0);
    const members=new Map(room.members.map(m=>[m.name,m.id]));
    for(const [name,count] of points)actions.push({
      name,key:members.has(name)?"player:"+members.get(name):"team:"+name,
      sub:count+(count===1?" vitória":" vitórias"),action:pollPanel
    });
    if(!points.size)text("Ninguém entrou ainda.");
  }else if(tab===2){
    for(const h of history)actions.push({name:h.winner+(h.game?.title?" · "+h.game.title:""),key:"result:"+h.id,
      sub:(devices[h.target]||"")+" · "+stamp(h.at),action:pollPanel});
    if(!room.history.length)text("Nenhuma partida registrada.");
  }else{
    const gameRow=(g,key,sub)=>actions.push({name:g.title,key,sub,action:()=>{
      const found=all.find(item=>item.system===g.system && (fold(displayTitle(item.name))===fold(g.title)||
        fold(item.key.split(/[\\/]/).pop().split(" (")[0].replace(/\.[^.]+$/,""))===fold(g.title)));
      if(g.system==="Xbox Series")showPanel("xboxOnly",found || {name:g.title});
      else if(found)openCard(found);
      else showPanel("filter",{query:g.title});
    }});
    for(const [i,g] of live.poll.choices.slice(0,5).entries()){
      const n=live.tally[i]||0;
      gameRow(g,"poll:"+(g.id||JSON.stringify([g.title,g.system])),n+(n===1?" voto":" votos"));
    }
    if(typeof live.selection?.title==="string")gameRow(live.selection,"selection","Do celular");
    for(const [i,q] of (room?.queue||[]).entries())gameRow(q.game,"queue:"+q.id,"Fila · "+(i+1));
  }
  const index=actions.findIndex(a=>a.key===state.restoreKey);
  if(index>=0)state.index=index;
  if(!actions.length)retry();
}
