// A sala só muda dentro de uma cópia. O servidor publica a cópia após o rename.
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {shuffle,bracket,advance,entrants,deadline,expired,crown} from './game.mjs';

const token=()=>randomBytes(32).toString('hex');
export const digest=value=>createHash('sha256').update(value).digest('hex');
const duration=12*60*60*1000;
const validId=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const conflict=()=>fail(409,'A sala mudou. Confira o placar e confirme novamente.');
const forbidden=()=>fail(403,'Use um convite válido ou pareie novamente.');
const invalid=()=>fail(400,'Confira os dados da sala.');
const invite=now=>({invite:token(),inviteUntil:now+duration});
const newRoom=now=>({
 id:randomUUID(),revision:0,closed:false,target:'xbox',members:[],queue:[],history:[],
 requests:[],...invite(now),created:now,results:0
});
const round=pool=>({id:randomUUID(),choices:shuffle(pool).slice(0,5),votes:{},closed:false});

export function init(saved,pool,now){
 const s=saved??{poll:round(pool),wins:[],teams:[]};
 s.champions??=s.t?.champion?crown([],s.t,null):[];
 s.sessions??=[];s.archives??=[];
 s.room??={...newRoom(now),results:s.wins.length};
 if(s.t&&!s.t.champion)s.room.matchId??=randomUUID();
 return s;
}

// O segredo privado só serve para emitir sessões. Não incluir em disco ou nas respostas.
export function authorize(s,headers,secret,now,management){
 const raw=headers.authorization?.startsWith('Bearer ')?headers.authorization.slice(7):'';
 const owner=!!management&&raw===management;
 const master=raw===secret||owner;
 const key=raw&&digest(secret+':'+raw);
 const session=key&&s.sessions.find(x=>x.key===key&&x.until>now);
 const manager=Boolean(management&&session?.owner===digest(management+':'+key));
 const host=Boolean(session&&(!session.owner||manager));
 const code=headers['x-bloom-invite'];
 const player=headers['x-bloom-player'];
 const identity=validId(player)?digest(s.room.id+':'+player):null;
 const known=identity?s.room.members.find(x=>x.identity===identity):null;
 const reconnect=known&&known.until>now&&code&&known.proof===digest(code);
 const invited=Boolean(!s.room.closed&&code&&(s.room.inviteUntil>now&&code===s.room.invite||reconnect));
 const member=invited?known:null;
 return {master,host,invited,identity,member,manager,owner,session:key};
}
export function pair(s,auth,secret,now,management){
 if(!auth.master)forbidden();
 const raw=token();
 const active=s.sessions.filter(x=>x.until>now);
 const sameRole=x=>Boolean(x.owner)===Boolean(auth.owner);
 s.sessions=active.filter(x=>!sameRole(x)).concat(active.filter(sameRole).slice(-7));
 const key=digest(secret+':'+raw);
 s.sessions.push({key,until:now+duration,...(auth.owner?{owner:digest(management+':'+key)}:{})});
 return {token:raw};
}

function ranking(wins){
 const counts=new Map();
 for(const name of wins)counts.set(name,(counts.get(name)||0)+1);
 return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,16);
}
function tallyOf(poll){
 const tally=poll.choices.map(()=>0);
 for(const n of Object.values(poll.votes))if(Number.isInteger(n)&&n>=0&&n<tally.length)tally[n]++;
 return tally;
}
export function snapshot(s,auth,now,screen=false){
 const r=s.room,hide=r.closed&&!auth.host;
 const room={id:r.id,revision:r.revision,closed:r.closed,target:r.target,
  members:hide?[]:r.members.map(({id,name,icon})=>({id,name,icon})),
  ...(r.game?.system==="Xbox Series"&&!hide?{game:r.game}:{}),
  queue:hide?[]:r.queue,history:hide?[]:r.history.slice(0,50),undoable:!r.closed&&!!r.undo};
 const {id,choices}=s.poll;
 const closed=r.closed||expired(s.poll,now);
 const out={room,poll:{id,choices:hide?[]:choices,closed},tally:hide?[]:tallyOf(s.poll),
  teams:hide?[]:s.teams,t:hide?undefined:s.t,ranking:hide?[]:ranking(s.wins)};
 if(screen){
  if(!r.closed&&s.selection&&now<s.selectionExpiry)out.selection=s.selection;
  return out;
 }
 out.remaining=!closed&&s.poll.endsAt?Math.max(0,s.poll.endsAt-now):null;
 out.champions=hide?[]:s.champions.slice(0,10);
 room.invited=auth.invited;room.drawn=r.drawn===s.poll.id;
 if(auth.host||auth.member)room.myVote=s.poll.votes[auth.host?'host':auth.identity]??null;
 if(auth.master)room.pairRequired=true;
 if(auth.host){
  if(auth.manager)room.mobile=true;
  room.host=true;room.matchId=r.matchId;
  room.archives=s.archives.map(({id,at,champion,results})=>({id,at,champion,results}));
  if(!r.closed&&r.inviteUntil>now)room.invite=r.invite;
 }
 if(auth.member)room.me=auth.member.id;
 return out;
}

function addPlayer(s,value,identity){
 const r=s.room;
 const name=typeof value?.name==='string'?value.name.trim().normalize('NFC'):'';
 const icon=value?.icon;
 if(!name||name.length>24||/[<>\u0000-\u001f]/.test(name)||!Number.isInteger(icon)||icon<0||icon>31)invalid();
 if(identity&&r.members.some(m=>m.identity===identity))return;
 const reserved=[...s.wins,...s.t?.waiting??[],...s.t?.next??[],...r.members.map(m=>m.name)];
 if(r.members.length>=16||reserved.some(n=>n.toLowerCase()===name.toLowerCase()))fail(409,'Nome indisponível ou sala cheia.');
 const ticket=identity?{proof:digest(r.invite),until:r.inviteUntil}:{};
 r.members.push({id:randomUUID(),identity,name,icon,...ticket});
}
function enqueue(r,game){
 if(!game)invalid();
 if(r.queue.length>=24)fail(409,'A fila já tem 24 jogos.');
 r.queue.push({id:randomUUID(),game});
}
function winner(s,winner,kind,now,memberId){
 const r=s.room;
 s.wins.push(winner);
 r.results++;
 r.history.unshift({id:randomUUID(),at:now,kind,winner,memberId,target:r.target,game:r.game});
 r.history.length=Math.min(r.history.length,101);
}
function tournamentNames(value){
 if(!Array.isArray(value)||value.some(n=>typeof n!=='string'||/[<>\u0000-\u001f]/.test(n)))invalid();
 return value.map(x=>x.trim().normalize('NFC'));
}
function archive(s,now){
 const r=s.room,top=ranking(s.wins);
 const champion=s.t?.champion??(top.length&&top[0][1]!==top[1]?.[1]?top[0][0]:null);
 s.archives.unshift({id:r.id,at:now,champion,results:r.results,ranking:top,
   history:r.history.slice(0,100),t:s.t,champions:s.champions});
 s.archives=s.archives.slice(0,20);
 r.closed=true;delete r.invite;delete r.inviteUntil;delete r.undo;
 delete s.selectionOwner;
 s.selection=null;s.selectionExpiry=0;
}
function checkLocalPlayers(game,pairs){
 if(game?.system==='Xbox Series'&&game.players<(pairs?4:2))
  throw Error('Para duplas, escolha um jogo para 4 pessoas no mesmo console.');
}
function select(s,game,now){
 checkLocalPlayers(game,s.t?.pairs&&!s.t.champion);
 delete s.selectionOwner;
 s.selection=game;s.selectionExpiry=game?now+600000:0;
 s.room.game=game??undefined;
}

export function apply(s,auth,body,{pool,games},now){
 const {action,value,id,player,requestId,roomId,revision}=body;
 const r=s.room;
 if(!auth.host){
  if(!auth.invited||!auth.identity||!validId(player)||digest(r.id+':'+player)!==auth.identity)forbidden();
  if(action!=='join'&&(action!=='vote'||!auth.member))forbidden();
 }
 if(roomId!==r.id||!validId(requestId))conflict();
 const actor=auth.host?'host':auth.identity;
 const signature=digest(JSON.stringify(action==='poll'&&body.players?[action,value,id,body.players]:[action,value,id]));
 // Um rascunho pode ser reenviado após muitas votações e até depois de Desfazer.
 const points=r.receipts??={};
 const receipt=auth.host&&points[requestId];
 if(receipt){
  if(signature!==receipt)conflict();
  return false;
 }
 const retry=r.requests.find(x=>x.actor===actor&&x.requestId===requestId);
 if(retry){
  if(retry.signature!==signature)conflict();
  return false;
 }
 // A enquete identifica o voto. Não exigir que todos votem em revisões diferentes.
 if(action!=='vote'&&revision!==r.revision)conflict();
 if(auth.phone&&action==='select'&&value===null&&s.selectionOwner!==auth.phone)forbidden();
 if(r.closed&&action!=='reopen'&&action!=='revoke')conflict();
 switch(action){
 case 'join':case 'add':
  addPlayer(s,value,action==='join'?auth.identity:null);break;
 case 'kick':{
  const member=r.members.find(m=>m.id===value);
  if(!member)conflict();
  r.members=r.members.filter(m=>m!==member);
  if(member.identity){
   if(!expired(s.poll,now))delete s.poll.votes[member.identity];
   Object.assign(r,invite(now));
  }
  break;
 }
 case 'rotate':
  for(const m of r.members){delete m.proof;delete m.until;}
  Object.assign(r,invite(now));break;
 case 'revoke':
  s.sessions=auth.manager?[]:s.sessions.filter(x=>x.owner);
  break;
 case 'transfer':
  if(!['xbox','switch','phone','android'].includes(value))invalid();
  r.target=value;break;
 case 'vote':{
  if(expired(s.poll,now)||id!==s.poll.id||!Number.isInteger(value)||!s.poll.choices[value]||!validId(player))conflict();
  s.poll.votes[auth.host?'host':auth.identity]=value;break;
 }
 case 'poll':{
  const endsAt=deadline(value,now);
  const minimum=body.players??2;
  if(!Number.isInteger(minimum)||minimum<2||minimum>16)invalid();
  const eligible=minimum===2?pool:pool.filter(g=>g.players>=minimum);
  if(!eligible.length)throw Error('Nenhum jogo para esse número de pessoas.');
  s.poll={...round(eligible),...(endsAt?{endsAt}:{})};break;
 }
 case 'close':s.poll.closed=true;break;
 case 'draw':{
  if(!expired(s.poll,now)||r.drawn===s.poll.id)conflict();
  const tally=tallyOf(s.poll),high=Math.max(...tally);
  const [choice]=shuffle(s.poll.choices.filter((_,i)=>tally[i]===high));
  enqueue(r,choice);r.drawn=s.poll.id;break;
 }
 case 'select':
  if(value!==null&&!games.has(value))invalid();
  if(auth.phone){
   // Uma sugestão não confirma qual jogo está em andamento.
   s.selection=games.get(value)??null;
   s.selectionExpiry=s.selection?now+600000:0;
   s.selectionOwner=s.selection?auth.phone:undefined;
  }else select(s,games.get(value)??null,now);
  break;
 case 'enqueue':enqueue(r,games.get(value));break;
 case 'remove':case 'next':case 'up':{
  const index=r.queue.findIndex(x=>x.id===value);
  if(index<0||action==='next'&&index!==0||action==='up'&&index===0)conflict();
  const [item]=r.queue.splice(index,1);
  if(action==='up')r.queue.splice(index-1,0,item);
  if(action==='next')select(s,item.game,now);
  break;
 }
 case 'teams':{
  const names=shuffle(tournamentNames(value));
  if(names.length%2||names.length<4)throw Error('Use um número par de participantes, a partir de 4.');
  bracket(names);s.teams=[];
  while(names.length)s.teams.push(names.splice(0,2).join(' + '));
  break;
 }
 case 'start':case 'rematch':{
  if(action==='rematch'&&(!s.t||id!==s.t.id))conflict();
  if(s.t&&!s.t.champion)throw Error('Termine o torneio atual.');
  const names=action==='start'?tournamentNames(value):entrants(s.t);
  const pairs=action==='rematch'?s.t.pairs:JSON.stringify(names)===JSON.stringify(s.teams);
  // A chave é eliminatória. Só os dois lados da partida jogam ao mesmo tempo.
  checkLocalPlayers(r.game,pairs);
  s.t={...bracket(names,pairs?83:40),id:randomUUID(),pairs:!!pairs};
  r.matchId=randomUUID();
  delete r.undo;break;
 }
 case 'win':case 'point':{
  if(Object.keys(points).length>=10000)fail(409,'Encerre a sala antes de começar outra série.');
  points[requestId]=signature;
  r.undo=structuredClone({t:s.t,champions:s.champions});
  if(action==='win'){
   if(!s.t||!r.matchId||id!==r.matchId)conflict();
   const name=advance(s.t,value);
   winner(s,name,'win',now,r.members.find(m=>m.name===name)?.id);
   r.matchId=s.t.champion?null:randomUUID();
   if(s.t.champion)s.champions=crown(s.champions,s.t,now);
  }else{
   const member=r.members.find(m=>m.id===value);
   if(!member)conflict();
   winner(s,member.name,'point',now,member.id);
  }
  break;
 }
 case 'undo':
  if(!r.undo||!r.history.length)conflict();
  if(r.history[0].kind==='win')r.matchId=randomUUID();
  Object.assign(s,r.undo);delete r.undo;
  s.wins.pop();r.history.shift();r.results--;break;
 case 'end':archive(s,now);break;
 case 'reopen':
  if(!r.closed)conflict();
  Object.assign(s,{room:newRoom(now),poll:round(pool),wins:[],teams:[],champions:[],t:undefined});
  break;
 default:invalid();
 }
 r.requests.push({actor,requestId,signature});
 if(r.requests.length>512)r.requests.shift();
 r.revision++;
 return true;
}
