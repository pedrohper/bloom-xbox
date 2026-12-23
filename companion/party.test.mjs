// Runs the browser script against a tiny DOM, including the state of the previous server.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('./party.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('./index.html',import.meta.url),'utf8');
async function page(state,key='',games=[],session=new Map(),mobile){
 const node=()=>({textContent:'',value:'',hidden:false,disabled:false,children:[],attrs:{},removeAttribute(k){delete this[k];},focus(){doc.activeElement=this;},append(n){this.children.push(n);},replaceChildren(){this.children=[];},setAttribute(k,v){this.attrs[k]=v;}});
 const ids=Object.fromEntries([...html.matchAll(/ id="(\w+)"/g)].map(m=>[m[1],node()]));
 const timers=[],sent=[],revoked=[],store=new Map(),requests=[],confirmations=[];let now=0,current=state,nextPost,online=true,allow=true;
 const doc={hidden:false,addEventListener(name,fn){this['on'+name]=fn;},getElementById:id=>{assert.ok(ids[id],id);return ids[id];},createElement:node,querySelectorAll:()=>[]};
 vm.runInNewContext(source,{
  document:doc,Date:class extends Date{static now(){return 10000+now;}},
  location:{origin:'http://local',hash:key?'#'+key:''},history:{replaceState(){}},crypto,performance:{now:()=>now},
  URL:{createObjectURL:()=> 'blob:test',revokeObjectURL:x=>revoked.push(x)},
  confirm:text=>{confirmations.push(text);return allow;},
  sessionStorage:{getItem:k=>session.get(k)??null,setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)},
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
  setInterval:(fn,ms)=>timers.push([fn,ms]),
  setTimeout:fn=>fn,clearTimeout(){},
  fetch:async(path,options)=>{
   requests.push({path,headers:options?.headers});
   if(!online)throw Error('sem rede');
   if(path.startsWith('/mobile/api/'))return mobile(path.slice(12),options);
   if(path.startsWith('/art/'))return {ok:true,blob:async()=>({})};
   if(options?.body){
    sent.push({...JSON.parse(options.body),auth:options.headers.Authorization});
    if(sent.at(-1).action==='pair'){
     current=structuredClone(current);
     current.room.pairRequired=false;current.room.host=true;
     return {ok:true,json:async()=>({token:'sessao'})};
    }
    if(nextPost){const response=nextPost;nextPost=null;return response;}
   }
   return {ok:true,json:async()=>structuredClone(path==='/games'?games:current)};
  }
 });
 const flush=()=>new Promise(r=>setImmediate(r));
 await flush();
 return {ids,doc,store,sent,flush,revoked,requests,confirmations,session,online:v=>online=v,confirm:v=>allow=v,
  delayPost(){
   const {promise,resolve}=Promise.withResolvers();nextPost=promise;
   return (data,status=200)=>resolve({status,ok:!data.error,json:async()=>structuredClone(data)});
  },
  set:s=>{current=s;},tick:async ms=>{now+=ms;for(const [fn] of timers)fn();await flush();},
  text:id=>ids[id].children.map(n=>n.textContent)};
}
const base=()=>({poll:{id:'p',choices:[{title:'One',system:'Snes'}],closed:false},tally:[0],teams:[],ranking:[]});
const won={id:'t1',round:1,waiting:[],next:['Ana'],champion:'Ana',results:[{pair:['Ana','Bia'],winner:'Ana',round:1}]};
test('contagem regressiva não redesenha os botões e bloqueia ao fim',async()=>{
 const p=await page({...base(),champions:[],remaining:61000});
 assert.equal(p.ids.countdown.hidden,false);assert.match(p.ids.countdown.textContent,/1:01/);
 const button=p.ids.options.children[0];
 p.set({...base(),champions:[],remaining:2000});await p.tick(59000);
 assert.equal(p.ids.options.children[0],button);assert.match(p.ids.countdown.textContent,/0:02/);
 p.set({...base(),champions:[],remaining:0});await p.tick(2000);
 assert.equal(p.ids.options.children[0].disabled,true);assert.match(p.ids.countdown.textContent,/esgotado/);
});
test('revanche aparece só para quem organiza',async()=>{
 const state={...base(),t:won,remaining:null,champions:[{id:'t1',name:'Ana',players:2,at:Date.UTC(2026,11,18,15)},{id:'t0',name:'Bia',players:4,at:null}]};
 const guest=await page(state);
 assert.ok(!guest.text('bracket').includes('Revanche'));assert.equal(guest.ids.countdown.hidden,true);
 assert.equal(guest.text('champions').length,2);assert.match(guest.text('champions')[0],/Ana.*2026/);assert.match(guest.text('champions')[1],/^Bia · 4 participantes$/);
 const host=await page(state,'chave');
 host.ids.bracket.children.find(n=>n.textContent==='Revanche').onclick();
 assert.equal(host.sent[0].action,'rematch');assert.equal(host.sent[0].id,'t1');assert.equal(host.sent[0].auth,'Bearer chave');
});
test('tempo escolhido acompanha a nova votação',async()=>{
 const p=await page({...base(),champions:[],remaining:null},'chave');
 p.ids.seconds.value='120';p.ids.new.onclick();assert.equal(p.sent[0].value,120);
 p.ids.seconds.value='0';p.ids.new.onclick();assert.equal(p.sent[1].value,0);
});
test('servidor anterior continua utilizável sem os controles novos',async()=>{
 const p=await page({...base(),t:won},'chave');
 assert.equal(p.ids.timing.hidden,true);assert.equal(p.ids.history.hidden,true);assert.equal(p.ids.countdown.hidden,true);
 assert.ok(!p.text('bracket').includes('Revanche'));assert.ok(p.text('bracket').includes('Campeão · Ana'));
});

test('consulta iniciada durante o envio à TV preserva a confirmação e o placar mais recente',async()=>{
 const p=await page(base(),'host',base().poll.choices);
 const reply=p.delayPost(),pending=p.ids.games.children[0].onclick();
 p.set({...base(),tally:[2]});await p.tick(3000);
 assert.equal(p.ids.tvStatus.textContent,'');
 reply(base());await pending;
 assert.match(p.ids.tvStatus.textContent,/One.*10 minutos/);
 assert.match(p.ids.votes.textContent,/2 votos/);
});

test('limpeza da TV tem prioridade sobre o erro tardio da seleção anterior',async()=>{
 const p=await page(base(),'host',base().poll.choices);
 const reply=p.delayPost(),pending=p.ids.games.children[0].onclick();
 await p.ids.clearTV.onclick();
 reply({error:'Erro anterior'});await pending;
 assert.match(p.ids.tvStatus.textContent,/removida/);
 assert.equal(p.ids.notice.textContent,'');
});

test('erro ao enviar à TV continua visível na biblioteca após a atualização automática',async()=>{
 const p=await page(base(),'host',base().poll.choices);
 const reply=p.delayPost(),pending=p.ids.games.children[0].onclick();
 reply({error:'Use o QR do anfitrião.'});await pending;
 await p.tick(3000);
 assert.match(p.ids.tvStatus.textContent,/QR do anfitrião/);
});

test('voto remoto mantém o botão focado e atualiza o total de votos',async()=>{
 const p=await page(base());
 const option=p.ids.options.children[0];
 p.set({...base(),tally:[1]});await p.tick(3000);
 assert.equal(p.ids.options.children[0],option);
 assert.match(option.textContent,/One.*1$/);
 assert.match(p.ids.votes.textContent,/1 voto$/);
});

test('voto remoto mantém o controle de torneio focado pelo anfitrião',async()=>{
 const state={...base(),t:won,champions:[]};
 const p=await page(state,'host');
 const rematch=p.ids.bracket.children.find(n=>n.textContent==='Revanche');
 p.set({...state,tally:[1]});await p.tick(3000);
 assert.ok(p.ids.bracket.children.includes(rematch));
});

test('confirmação do voto durante a consulta marca a escolha sem reverter o placar',async()=>{
 const p=await page(base());
 const reply=p.delayPost(),pending=p.ids.options.children[0].onclick();
 p.set({...base(),tally:[2]});await p.tick(3000);
 reply({...base(),tally:[1]});await pending;
 assert.equal(p.ids.options.children[0].attrs['aria-pressed'],'true');
 assert.match(p.ids.votes.textContent,/2 votos/);
});

test('a resposta atrasada do primeiro voto não desfaz a segunda escolha',async()=>{
 const state=base();
 state.poll.choices.push({title:'Two',system:'Snes'});state.tally=[0,0];
 const p=await page(state);
 const reply=p.delayPost(),pending=p.ids.options.children[0].onclick();
 p.set({...state,tally:[0,1]});await p.ids.options.children[1].onclick();
 reply({...state,tally:[1,0]});await pending;
 p.set({...state,tally:[1,1]});await p.tick(3000);
 assert.deepEqual(p.ids.options.children.map(b=>b.attrs['aria-pressed']),['false','true']);
});

test('a consulta não suprime uma recusa ao iniciar o torneio',async()=>{
 const p=await page(base(),'host');
 const reply=p.delayPost(),pending=p.ids.start.onclick();
 await p.tick(3000);
 reply({error:'Participantes insuficientes.'});await pending;
 assert.match(p.ids.notice.textContent,/Participantes insuficientes/);
});

const game={id:'mario',title:'Mario',system:'SNES'};
const room=(changes={})=>({...base(),champions:[],room:{
 id:'r1',revision:5,target:'xbox',closed:false,members:[{id:'A1',name:'Ana',icon:0}],
 queue:[{id:'f1',game}],history:[],undoable:false,...changes
}});
const hostRoom=(changes={})=>room({host:true,invite:'convite',archives:[],...changes});
test('anfitrião troca QR por sessão da aba e protege acesso ao catálogo',async()=>{
 const p=await page(room({pairRequired:true}),'raiz',[game]);
 assert.equal(p.sent[0].action,'pair');assert.equal(p.sent[0].auth,'Bearer raiz');
 assert(!Array.from(p.session.values()).includes('raiz'));
 assert.equal(p.requests.find(x=>x.path==='/games').headers.Authorization,'Bearer sessao');
 const again=await page(hostRoom(),'',[],p.session);
 assert.equal(again.requests[0].headers.Authorization,'Bearer sessao');
 assert.equal(again.ids.invite.value,'http://local/#join=convite');
});
test('convidado recebe placar e entra com convite e identidade privada',async()=>{
 const observer=await page(room());
 assert(observer.ids.openLibrary.hidden && observer.ids.joinBox.hidden);
 assert(!observer.requests.some(x=>x.path==='/games'));
 const p=await page(room(),'join=xyz');
 assert(!p.ids.joinBox.hidden);
 assert.equal(p.requests[0].headers['X-Bloom-Invite'],'xyz');
 p.ids.nickname.value=' Bia ';p.ids.icon.value='4';
 await p.ids.join.onclick();
 assert.deepEqual(p.sent[0].value,{name:'Bia',icon:4});
 assert.equal(p.sent[0].action,'join');assert.equal(p.sent[0].auth,undefined);
 assert.equal(p.sent[0].player,p.requests[0].headers['X-Bloom-Player']);
 assert.equal(p.sent[0].revision,5);assert.equal(p.sent[0].roomId,'r1');
 assert.match(p.sent[0].requestId,/^[a-f0-9]{32}$/);
 p.set(room({revision:6,me:'A1'}));await p.tick(3000);
 assert(p.ids.joinBox.hidden);assert.match(p.ids.identity.textContent,/Ana/);
 assert(!p.requests.some(x=>x.path==='/games'));
});
test('fila identifica jogo e item por ID, confirma transição e só anuncia destino aceito',async()=>{
 const p=await page(hostRoom(),'host',[game]);
 await p.ids.enqueue.onclick();await p.ids.games.children[0].onclick();
 assert.equal(p.sent[0].action,'enqueue');assert.equal(p.sent[0].value,game.id);
 await p.ids.next.onclick();assert.equal(p.sent[1].value,'f1');
 p.ids.device.value='switch';p.confirm(false);await p.ids.transfer.onclick();
 assert.equal(p.sent.length,2);
 p.confirm(true);const reply=p.delayPost(),pending=p.ids.transfer.onclick();
 assert.doesNotMatch(p.ids.destination.textContent,/Switch/);
 reply(hostRoom({revision:6,target:'switch'}));await pending;
 assert.equal(p.sent[2].value,'switch');assert.match(p.ids.destination.textContent,/Abra o jogo no Switch/);
});
test('pontuação exige prévia e mantém o rascunho até reconfirmação manual após conflito',async()=>{
 const p=await page(hostRoom(),'host');
 const score=()=>p.ids.members.children.find(n=>n.textContent.includes('Ponto'));
 p.confirm(false);await score().onclick();assert.equal(p.sent.length,0);
 p.confirm(true);
 const reply=p.delayPost(),pending=score().onclick();
 p.set({...hostRoom({revision:6}),ranking:[['Ana',1]]});
 reply({error:'Revisão antiga.'},409);await pending;await p.flush();
 assert.equal(p.sent.length,1);assert.equal(p.sent[0].value,'A1');
 assert.equal(p.sent[0].action,'point');assert.equal(p.sent[0].revision,5);
 assert(!p.ids.draft.hidden);assert.match(p.ids.pending.textContent,/Ana/);
 assert.match(p.ids.ranking.children[0].textContent,/1/);
 await p.ids.retry.onclick();assert.equal(p.sent.length,2);
 assert.equal(p.sent[0].requestId,p.sent[1].requestId);
 assert.equal(p.sent[1].revision,6);assert.match(p.confirmations.at(-1),/Ana.*2/);
 assert(p.ids.draft.hidden);
});
test('queda de rede deixa último placar e rascunho, sem reenvio automático',async()=>{
 const p=await page({...hostRoom(),ranking:[['Ana',2]]},'host');
 p.online(false);
 await p.ids.members.children.find(n=>n.textContent.includes('Ponto')).onclick();
 await p.tick(3000);
 assert.match(p.ids.connection.textContent,/Reconectando.*\d{2}:\d{2}/);
 assert.match(p.ids.pending.textContent,/Ainda não enviado/);
 assert.match(p.ids.ranking.children[0].textContent,/Ana.*2/);
 p.online(true);await p.tick(3000);
 assert.equal(p.sent.length,0);assert(!p.ids.draft.hidden);
 p.set(hostRoom({id:'r2',revision:1}));await p.tick(3000);
 assert(p.ids.draft.hidden);
});
test('sala fechada oculta convite e ações, organiza nova sala com um toque',async()=>{
 const p=await page(hostRoom({closed:true}),'host');
 assert(p.ids.manage.hidden && p.ids.openLibrary.hidden);
 assert(!p.ids.reopen.hidden);assert.equal(p.ids.invite.value,'');
 await p.ids.reopen.onclick();assert.equal(p.sent[0].action,'reopen');
});
test('capas privadas usam a sessão e liberam o arquivo ao trocar a busca',async()=>{
 const p=await page(hostRoom(),'host',[{...game,art:7}]);
 assert.equal(p.requests.find(x=>x.path==='/art/7').headers.Authorization,'Bearer host');
 p.ids.search.value='xyz';p.ids.search.oninput();
 assert.deepEqual(p.revoked,['blob:test']);
});
test('organizador inscreve jogador local, prioriza item da fila e sorteia voto encerrado',async()=>{
 const state=hostRoom({queue:[{id:'f1',game},{id:'f2',game}]});state.poll.closed=true;
 const p=await page(state,'host');p.ids.nickname.value='Gui';p.ids.icon.value='1';
 await p.ids.join.onclick();assert.equal(p.sent[0].action,'add');
 await p.ids.queue.children.find(b=>b.textContent.includes('Subir')).onclick();
 assert.equal(p.sent[1].action,'up');assert.equal(p.sent[1].value,'f2');
 await p.ids.draw.onclick();assert.equal(p.sent[2].action,'draw');
});
test('reconexão reconhece perda da sessão de organização e apaga o catálogo',async()=>{
 const p=await page(hostRoom(),'host',[game]);
 p.set(room());await p.tick(3000);
 assert.equal(p.ids.games.children.length,0);assert.equal(p.ids.invite.value,'');
 assert.match(p.ids.notice.textContent,/organiza|anfitrião/i);
 await p.tick(3000);
 assert.equal(p.requests.at(-1).headers.Authorization,undefined);
});
test('convite expirado não oferece cadastro e sala encerrada remove opções antes exibidas',async()=>{
 const p=await page(room({invited:false}),'join=test');
 assert(p.ids.joinBox.hidden);assert.match(p.ids.identity.textContent,/novo convite/);
 const closed=room({closed:true,revision:6});closed.poll={...closed.poll,closed:true,choices:[]};closed.tally=[];
 p.set(closed);await p.tick(3000);
 assert.equal(p.ids.options.children.length,0);
});
test('bloqueia transição offline até a leitura do placar mais recente',async()=>{
 const p=await page(hostRoom(),'host');
 p.online(false);await p.tick(3000);
 assert.equal(p.ids.transfer.disabled,true);p.online(true);await p.tick(3000);
 assert.equal(p.ids.transfer.disabled,false);
 assert.equal(p.ids.notice.textContent,'');
});
test('nomes de convidados com vírgulas são preservados ao criar duplas',async()=>{
 const members=['Leo, Jr','Ana','Bia','Beto'].map((name,id)=>({id,name,icon:1}));
 const p=await page(hostRoom({members}),'host');
 p.ids.roster.onclick();await p.ids.teams.onclick();
 assert.deepEqual(p.sent[0].value,members.map(m=>m.name));
});
test('resultado interrompido é recuperado apenas na mesma sala e por um organizador',async()=>{
 const p=await page(hostRoom(),'host');
 p.online(false);await p.ids.members.children.find(b=>b.textContent.includes('Ponto')).onclick();
 const resumed=await page(hostRoom(),'host',[],p.session);
 assert(!resumed.ids.draft.hidden);assert.match(resumed.ids.pending.textContent,/Ana/);
 const guest=await page(room(),'join=guest',[],p.session);
 assert(guest.ids.draft.hidden);
 assert.equal(guest.ids.pending.textContent,'');
});
test('botão envia identificador do confronto e reflete o voto registrado no servidor',async()=>{
 const state={...hostRoom({matchId:'partida-11',myVote:0}),t:{id:'t1',round:1,waiting:['Ana','Bia'],next:[],results:[]}};
 const p=await page(state,'host');
 await p.ids.bracket.children.find(n=>n.textContent==='Ana venceu').onclick();
 assert.equal(p.sent[0].id,'partida-11');
 assert.equal(p.ids.options.children[0].attrs['aria-pressed'],'true');
});

function mobileAPI(){
 const device={id:'device-1',name:'Moto G',profile:'Ronaldo',expiresAt:300000};
 const api={calls:[],active:false,devices:[device],profiles:['Pedro','Ronaldo','Gustavo']};
 api.request=async(path,options)=>{
  api.calls.push({path,options});
  const {devices,profiles,active}=api;
  const response=(data,status=200)=>({ok:status<400,status,json:async()=>data});
  if(api.expired)return response({},403);
  if(path==='devices')return response({devices,profiles,active});
  if(path==='code'){
   api.active=true;
   if(api.wait)await api.wait;
   return response({code:'012345',expiresAt:70000,qr:'data:image/svg+xml;base64,PHN2Zy8+'});
  }
  if(path==='cancel')api.active=false;
  if(path==='revoke')api.devices=[];
  return response(null,204);
 };
 return api;
}
async function panel(api){
 const p=await page(hostRoom({mobile:true}),'host',[],new Map(),api.request);
 assert.equal(p.ids.devicesPanel?.hidden,false);
 p.ids.devicesPanel.open=true;
 await p.ids.devicesPanel.ontoggle();
 await p.flush();
 return p;
}
function noCode(ids){
 assert.equal(ids.pairCode.textContent,'');
 assert(!ids.pairLink.href);
 assert(!ids.pairQR.src);
 assert(ids.codeBox.hidden);
}
test('convidado e servidor sem gestão de dispositivos não habilitam pareamento',async()=>{
 for(const [state,key] of [[room({mobile:true}),'join=guest'],[hostRoom(),'host'],[hostRoom({mobile:true}),'']]){
  const p=await page(state,key);
  assert(p.ids.devicesPanel?.hidden);
  assert(!p.requests.some(x=>x.path.startsWith('/mobile/')));
 }
});
test('código privado identifica o perfil e some ao ser usado sem gravar credenciais',async()=>{
 const api=mobileAPI(),p=await panel(api);
 assert.deepEqual(p.text('mobileProfile'),api.profiles);
 p.ids.mobileProfile.value='Ronaldo';
 await p.ids.createCode.onclick();
 assert.equal(p.ids.pairCode.textContent,'012345');
 assert.equal(p.ids.pairLink.href,'http://local/mobile/#pair=012345');
 assert.match(p.ids.pairQR.src,/^data:image\/svg/);
 const call=api.calls.find(x=>x.path==='code');
 assert.deepEqual(JSON.parse(call.options.body),{profile:'Ronaldo'});
 assert.equal(call.options.method,'POST');
 assert(api.calls.every(x=>x.options.cache==='no-store'&&x.options.headers.Authorization==='Bearer host'));
 for(const value of [...p.store.values(),...p.session.values()])assert.doesNotMatch(value,/012345|host/);
 api.active=false;
 await p.tick(3000);noCode(p.ids);
 assert.equal(p.doc.activeElement===p.ids.createCode,true);
});
test('cancela ou expira o QR e remove o link mesmo sem conexão',async()=>{
 const api=mobileAPI(),p=await panel(api);
 p.ids.mobileProfile.value='Pedro';
 await p.ids.createCode.onclick();await p.ids.cancelCode.onclick();
 noCode(p.ids);assert(api.calls.some(x=>x.path==='cancel'));
 await p.ids.createCode.onclick();p.online(false);
 await p.tick(61000);noCode(p.ids);
 assert.match(p.ids.deviceMessage.textContent,/expirou/i);
});
test('exige confirmação individual e remove o aparelho pelo identificador',async()=>{
 const api=mobileAPI(),p=await panel(api);
 const button=p.ids.deviceList.children.find(n=>n.textContent.includes('Revogar'));
 assert.match(button.textContent,/Moto G.*Ronaldo/);
 p.confirm(false);await button.onclick();
 assert(!api.calls.some(x=>x.path==='revoke'));
 p.confirm(true);await button.onclick();await p.flush();
 assert.deepEqual(JSON.parse(api.calls.find(x=>x.path==='revoke').options.body),{id:'device-1'});
 assert(!p.text('deviceList').join().includes('Moto G'));
});
test('não exibe código atrasado quando a sessão muda no meio da geração',async()=>{
 const api=mobileAPI(),p=await panel(api);
 const {promise,resolve}=Promise.withResolvers();api.wait=promise;
 p.ids.mobileProfile.value='Gustavo';
 const pending=p.ids.createCode.onclick();
 p.set(room({revision:8}));await p.tick(3000);
 resolve();await pending;noCode(p.ids);
 assert(p.ids.devicesPanel.hidden);assert.equal(p.ids.deviceList.children.length,0);
});
test('fecha o painel e apaga credenciais se a API de gestão revoga a sessão',async()=>{
 const api=mobileAPI(),p=await panel(api);
 api.expired=true;p.ids.mobileProfile.value='Pedro';
 await p.ids.createCode.onclick();noCode(p.ids);
 assert(p.ids.devicesPanel.hidden);assert.equal(p.ids.mobileProfile.children.length,0);
 assert.equal(p.ids.invite.value,'');
});
test('ocultar a aba limpa código e nomes, fecha a gestão e suspende consultas',async()=>{
 const api=mobileAPI(),p=await panel(api);
 await p.ids.createCode.onclick();
 assert.equal(p.ids.pairCode.textContent,'012345');
 const calls=api.calls.length;
 p.doc.hidden=true;p.doc.onvisibilitychange();
 noCode(p.ids);
 assert(!p.ids.devicesPanel.open);assert.equal(p.ids.deviceList.children.length,0);
 p.doc.hidden=false;await p.tick(3000);
 assert.equal(api.calls.length,calls);
 p.ids.devicesPanel.open=true;await p.ids.devicesPanel.ontoggle();
 assert(!p.ids.cancelCode.hidden);
 noCode(p.ids);
});
test('após perder o convite, a tela pública não revela o voto anterior',async()=>{
 const p=await page(room({me:'A1',myVote:0}),'join=convite');
 await p.ids.options.children[0].onclick();
 p.set(room({revision:6,invited:false}));await p.tick(3000);
 assert.equal(p.ids.options.children[0].attrs['aria-pressed'],'false');
});
test('filtro Xbox inclui jogos sem arte e explica a troca de modo',async()=>{
 const xbox={id:'arena',title:'Arena',system:'Xbox Series',players:4};
 const p=await page(hostRoom(),'host',[{...game,art:1},xbox,{...xbox,id:'duo',players:2}]);
 p.ids.system.value=xbox.system;
 p.ids.minimum.value='4';
 p.ids.system.onchange();
 assert.equal(p.ids.games.children.length,1);
 p.ids.games.children[0].onclick();
 await p.flush();
 assert.match(p.ids.tvStatus.textContent,/Salve.*modo normal.*reinicia/);
 p.ids.pollPlayers.value='4';
 p.ids.new.onclick();
 assert.equal(p.sent.at(-1).players,4);
});
