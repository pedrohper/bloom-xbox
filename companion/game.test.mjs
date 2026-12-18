import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advance,bracket,crown,deadline,entrants,expired} from './game.mjs';
for(let count=2;count<=16;count++)test(count+' participantes',()=>{
 const t=bracket(Array.from({length:count},(_,i)=>'Pessoa '+i));
 for(let i=0;i<count-1;i++)advance(t,i%2);
 assert.ok(t.champion);assert.equal(t.results.length,count-1);
 assert.throws(()=>advance(t,0));
});
test('não aceita nomes duplicados',()=>assert.throws(()=>bracket(['Gus','gus'])));
for(const count of [2,3,5,8,16])test('revanche recupera os '+count+' participantes',()=>{
 const names=Array.from({length:count},(_,i)=>'Pessoa '+i),t=bracket(names);
 while(!t.champion)advance(t,1);
 assert.deepEqual(entrants(t).sort(),names.sort());
});
test('revanche exige torneio encerrado',()=>{
 assert.throws(()=>entrants(undefined));
 assert.throws(()=>entrants(bracket(['A','B'])));
});
test('tempo da votação é opcional e limitado',()=>{
 for(const none of [undefined,null,0])assert.equal(deadline(none,1000),null);
 assert.equal(deadline(60,1000),61000);
 for(const bad of [-1,14,3601,30.5,'60',NaN,true,[60],{}])assert.throws(()=>deadline(bad,1000));
 assert.equal(expired({closed:false},9e15),false);
 assert.equal(expired({closed:true},0),true);
 assert.equal(expired({closed:false,endsAt:61000},60999),false);
 assert.equal(expired({closed:false,endsAt:61000},61000),true);
});
test('histórico guarda os 50 campeões mais recentes',()=>{
 let list=[];
 for(let i=0;i<55;i++)list=crown(list,{id:'t'+i,champion:'P'+i,results:[{}]},i);
 assert.equal(list.length,50);
 assert.deepEqual(list[0],{id:'t54',name:'P54',players:2,at:54});
});
