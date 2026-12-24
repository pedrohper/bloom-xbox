import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchAchievements,readAchievements} from './achievements.mjs';
const catalog=[{id:'z',system:'Super Nintendo',title:'Legend of Zelda, The - A Link to the Past'},{id:'o',system:'Nintendo 64',title:'Zelda Ocarina of Time'},{id:'s',system:'Mega Drive',title:'Sonic the Hedgehog'}];
const game=(Title,ConsoleID,NumAwarded=3,MaxPossible=10)=>({Title,ConsoleID,NumAwarded,MaxPossible});
test('liga o jogo mesmo com o nome escrito de outro jeito',()=>{
 const found=matchAchievements([game('The Legend of Zelda: A Link to the Past | Zelda no Densetsu',3),game('Legend of Zelda, The: Ocarina of Time',2)],catalog);
 assert.deepEqual([...found],[['z',{won:3,total:10}],['o',{won:3,total:10}]]);
});
test('hack, coleção extra, outro console e números estranhos ficam de fora',()=>{
 assert.equal(matchAchievements([game('~Hack~ Sonic the Hedgehog',1),game('Sonic the Hedgehog [Subset - Bonus]',1),game('Sonic the Hedgehog',11),game('Sonic the Hedgehog',1,0),game('Sonic the Hedgehog',1,11),game(null,1)],catalog).size,0);
});
test('lê todas as páginas e nunca mostra a chave no erro',async()=>{
 const asked=[];
 const pages=async url=>{const offset=+new URL(url).searchParams.get('o');asked.push(offset);return {ok:true,json:async()=>({Total:501,Results:Array(offset?1:500).fill(game('X',1))})};};
 assert.equal((await readAchievements({user:'u',key:'segredo'},pages)).length,501);
 assert.deepEqual(asked,[0,500]);
 await assert.rejects(readAchievements({user:'u',key:'segredo'},async()=>({ok:false,status:401})),error=>/401/.test(error.message)&&!error.message.includes('segredo'));
});
