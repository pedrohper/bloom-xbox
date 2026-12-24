/** "Sugerir na TV": o jogo escolhido num aparelho aparece no Bloom dos outros por alguns minutos. */
const lifespan=10*60000;
const invalid=()=>{throw Object.assign(new Error('Confira os dados enviados.'),{status:400});};

export function suggest(state,{profile,game,device},index,now){
 if(typeof game!=='string')invalid();
 const key=index.key(game);
 // Um jogo que só existe no aparelho de quem sugeriu não abre na TV.
 if(key)state.mobile.suggestion={key,profile,device,at:now};
}
export function currentSuggestion(state,index,now){
 const found=state.mobile?.suggestion;
 if(!found||now-found.at>=lifespan)return null;
 return {...index.describe(found.key),profile:found.profile,device:found.device,at:found.at};
}
