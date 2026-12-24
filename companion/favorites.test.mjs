import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gameIndex,mark,syncAvatars,syncFavorites} from './favorites.mjs';
const index=gameIndex([{id:'k1',hub:'hub1',system:'Nintendo (NES)',versions:['Kirby (USA)','Kirby (PT-BR)']},{id:'k2',hub:'hub2',system:'Super Nintendo',versions:['F-Zero (USA)']}]);
const sync=(state,changes,now=100,profile='Pedro')=>syncFavorites(state,{profile,changes},index,now).favorites.map(g=>g.id);
test('o mesmo jogo vale pelo nome do Hub e pelo arquivo do Xbox',()=>{
 const state={};
 assert.deepEqual(sync(state,[{game:'NES|Kirby (PT-BR)',value:true,at:10}]),['hub1']);
 assert.deepEqual(sync(state,[{game:'hub1',value:false,at:20}]),[]);
 assert.deepEqual(syncFavorites(state,{profile:'Pedro',changes:[{game:'hub2',value:true,at:21},{game:'Wii|Nada',value:true,at:22}]},index,100),{profile:'Pedro',favorites:[{id:'hub2',files:['Super Nintendo|F-Zero (USA)']}],unknown:['Wii|Nada']});
});
test('vence a mudança mais recente, mesmo que chegue antes',()=>{
 const state={};
 sync(state,[{game:'hub1',value:false,at:50}]);
 assert.deepEqual(sync(state,[{game:'hub1',value:true,at:40}]),[]);
 assert.deepEqual(sync(state,[{game:'hub1',value:true,at:60}]),['hub1']);
});
test('a primeira sincronização soma os favoritos sem ressuscitar o que já foi tirado',()=>{
 const state={mobile:{devices:[],people:{Pedro:{favorites:['k1'],history:[],totalSeconds:0}}}};
 assert.deepEqual(sync(state,[{game:'hub2',value:true,at:1}]),['hub1','hub2']);
 sync(state,[{game:'hub1',value:false,at:30}]);
 assert.deepEqual(sync(state,[{game:'hub1',value:true,at:1}]),['hub2']);
});
test('relógio adiantado não trava as próximas mudanças',()=>{
 const state={};
 sync(state,[{game:'hub1',value:true,at:9e12}],100);
 assert.deepEqual(sync(state,[{game:'hub1',value:false,at:101}],200),[]);
});
test('cada pessoa tem os seus, lojas entram e o desconhecido é ignorado',()=>{
 const state={};
 assert.deepEqual(sync(state,[{game:'xbox-9abc',value:true,at:1},{game:'Wii|Nada',value:true,at:1}]),['xbox-9abc']);
 assert.deepEqual(sync(state,[],100,'Ronaldo'),[]);
});
test('recusa perfil, tipo e quantidade inválidos',()=>{
 for(const body of [{profile:'Festa',changes:[]},{profile:'Pedro'},{profile:'Pedro',changes:[{game:'hub1',value:1,at:1}]},{profile:'Pedro',changes:[null]},{profile:'Pedro',changes:Array(2001).fill({game:'x',value:true,at:1})}])
  assert.throws(()=>syncFavorites({},body,index,1),{status:400});
});
test('marcar pelo celular usa o mesmo registro',()=>{
 const library={favorites:['k1']};mark(library,'k1',false,5);mark(library,'k2',true,6);
 assert.deepEqual(library.favorites,['k2']);
});
test('o ícone trocado por último vale em todos os aparelhos, um por pessoa',()=>{
 const state={};
 assert.deepEqual(syncAvatars(state,{Pedro:{name:'Link',at:50}},100),{Pedro:{name:'Link',at:50}});
 assert.deepEqual(syncAvatars(state,{Pedro:{name:'Mario',at:40},Ronaldo:{name:'Goku',at:1}},100),{Pedro:{name:'Link',at:50},Ronaldo:{name:'Goku',at:1}});
 assert.deepEqual(syncAvatars(state,undefined,100).Pedro.name,'Link');
});
test('ícone com relógio adiantado não trava a próxima troca',()=>{
 const state={};
 syncAvatars(state,{Pedro:{name:'Link',at:9e12}},100);
 assert.equal(syncAvatars(state,{Pedro:{name:'Mario',at:150}},200).Pedro.name,'Mario');
});
test('recusa ícone inválido e perfil de fora',()=>{
 for(const sent of [null,[],'x',{Festa:{name:'Link',at:1}},{Pedro:null},{Pedro:{name:'<b>',at:1}},{Pedro:{name:'',at:1}},{Pedro:{name:'Link',at:0}}])
  assert.throws(()=>syncAvatars({},sent,1),{status:400});
});
