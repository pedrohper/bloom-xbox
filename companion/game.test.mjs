import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advance,bracket} from './game.mjs';
for(let count=2;count<=16;count++)test(count+' participantes',()=>{
 const t=bracket(Array.from({length:count},(_,i)=>'Pessoa '+i));
 for(let i=0;i<count-1;i++)advance(t,i%2);
 assert.ok(t.champion);assert.equal(t.results.length,count-1);
 assert.throws(()=>advance(t,0));
});
test('não aceita nomes duplicados',()=>assert.throws(()=>bracket(['Gus','gus'])));
