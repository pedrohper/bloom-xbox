import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gameIndex} from './favorites.mjs';
import {currentSuggestion,suggest} from './suggestion.mjs';
const index=gameIndex([{id:'k1',hub:'hub1',system:'Nintendo (NES)',versions:['Kirby (USA)']}]);
const sent={profile:'Pedro',device:'android-1'};
test('a sugestão vale para todos por dez minutos e a nova substitui a antiga',()=>{
 const state={mobile:{}};
 assert.equal(currentSuggestion(state,index,1),null);
 suggest(state,{...sent,game:'hub1'},index,1000);
 assert.deepEqual(currentSuggestion(state,index,2000),{id:'hub1',files:['NES|Kirby (USA)'],profile:'Pedro',device:'android-1',at:1000});
 suggest(state,{...sent,game:'xbox-9abc'},index,3000);
 assert.equal(currentSuggestion(state,index,3000+599999).id,'xbox-9abc');
 assert.equal(currentSuggestion(state,index,3000+600000),null);
});
test('jogo que ninguém mais tem não vira sugestão; dado inválido é recusado',()=>{
 const state={mobile:{}};
 suggest(state,{...sent,game:'Wii|Nada'},index,1);assert.equal(currentSuggestion(state,index,1),null);
 assert.throws(()=>suggest(state,{...sent,game:{}},index,1),{status:400});
});
