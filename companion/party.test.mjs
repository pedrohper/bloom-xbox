// Runs the browser script against a tiny DOM, including the state of the previous server.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('./party.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('./index.html',import.meta.url),'utf8');
async function page(state,key=''){
 const node=()=>({textContent:'',value:'',hidden:false,disabled:false,children:[],attrs:{},append(n){this.children.push(n);},replaceChildren(){this.children=[];},setAttribute(k,v){this.attrs[k]=v;}});
 const ids=Object.fromEntries([...html.matchAll(/ id="(\w+)"/g)].map(m=>[m[1],node()]));
 const timers=[],sent=[],store=new Map();let now=0,current=state;
 vm.runInNewContext(source,{
  document:{hidden:false,getElementById:id=>{assert.ok(ids[id],id);return ids[id];},createElement:node,querySelectorAll:()=>[]},
  location:{hash:key?'#'+key:''},history:{replaceState(){}},crypto,performance:{now:()=>now},
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
  setInterval:(fn,ms)=>timers.push([fn,ms]),
  fetch:async(path,options)=>{if(options?.body)sent.push({...JSON.parse(options.body),auth:options.headers.Authorization});return {ok:true,json:async()=>structuredClone(path==='/games'?[]:current)};}
 });
 const flush=()=>new Promise(r=>setImmediate(r));
 await flush();
 return {ids,sent,flush,set:s=>{current=s;},tick:async ms=>{now+=ms;for(const [fn] of timers)fn();await flush();},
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
