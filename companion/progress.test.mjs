import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gameIndex} from './favorites.mjs';
import {syncProgress} from './progress.mjs';
const index=gameIndex([{id:'k1',hub:'hub1',system:'Nintendo (NES)',versions:['Kirby (USA)']}]);
const start=()=>({mobile:{people:{Pedro:{},Ronaldo:{}}}});
const sync=(state,device,sent={},now=100,profile='Pedro')=>syncProgress(state,profile,{device:device+'-0000000',...sent},index,now);
const kirby='NES|Kirby (USA)';
test('soma o tempo dos aparelhos sem contar a mesma partida duas vezes',()=>{
 const state=start();
 sync(state,'xbox',{played:{[kirby]:600}});sync(state,'xbox',{played:{[kirby]:600}});
 assert.equal(sync(state,'switch',{played:{hub1:60}}).games[0].others,600);
 assert.equal(sync(state,'xbox',{played:{[kirby]:700}}).games[0].others,60);
 assert.equal(sync(state,'celular').games[0].others,760);
 // Histórico cortado no aparelho não diminui o que já foi somado.
 sync(state,'xbox',{played:{[kirby]:10}});assert.equal(sync(state,'celular').games[0].others,760);
});
test('nota e andamento: vence a mudança mais recente de cada um',()=>{
 const state=start();
 sync(state,'xbox',{marks:[{game:kirby,stage:{value:'Jogando',at:10},rating:{value:4,at:50}}]});
 const {games:[game]}=sync(state,'switch',{marks:[{game:'hub1',stage:{value:'Zerado',at:20},rating:{value:1,at:40}}]});
 assert.deepEqual(game,{id:'hub1',files:[kirby],stage:{value:'Zerado',at:20},rating:{value:4,at:50},achievements:undefined,others:0});
 assert.deepEqual(sync(state,'switch',{marks:[{game:'hub1',stage:{value:null,at:9e12}}]}).games[0].stage,{value:null,at:100});
 assert.equal(sync(state,'xbox',{marks:[{game:'hub1',stage:{value:'Jogando',at:150}}]},200).games[0].stage.value,'Jogando');
});
test('cada pessoa tem o próprio progresso e o jogo desconhecido volta como aviso',()=>{
 const state=start();
 assert.deepEqual(sync(state,'xbox',{played:{'Wii|Nada':9},marks:[{game:'xbox-9abc',stage:{value:'Zerado',at:1}}]}).unknown,['Wii|Nada']);
 assert.deepEqual(sync(state,'xbox',{},100,'Ronaldo'),{unknown:[],games:[]});
});
test('as conquistas chegam junto, mesmo em jogo sem outra marca, e não ficam gravadas',()=>{
 const state=start(),won=new Map([['k1',{won:3,total:10}]]);
 const {games:[game]}=syncProgress(state,'Pedro',{device:'xbox-0000000'},index,1,won);
 assert.deepEqual([game.id,game.achievements,game.others],['hub1',{won:3,total:10},0]);
 assert.deepEqual(state.mobile.people.Pedro.progress,{});
});
test('recusa dados inválidos sem aceitar parte deles',()=>{
 for(const sent of [null,[],{device:'x'},{device:'xbox-0000000',played:[]},{device:'xbox-0000000',played:{hub1:-1}},{device:'xbox-0000000',played:{hub1:1.5}},
  {device:'xbox-0000000',marks:[null]},{device:'xbox-0000000',marks:[{game:'hub1',stage:{value:'Outro',at:1}}]},{device:'xbox-0000000',marks:[{game:'hub1',rating:{value:6,at:1}}]},
  {device:'xbox-0000000',marks:[{game:'hub1',rating:{value:1,at:0}}]},{device:'xbox-0000000',marks:Array(1001).fill({game:'hub1'})}])
  assert.throws(()=>syncProgress(start(),'Pedro',sent,index,1),{status:400});
});
