"use strict";
function xboxSystem() {
  const games = window.LOJAS.jogos.filter(g => g.system === "Xbox Series");
  return {name:"Xbox Series", games:games.map((g,i) => ({
    id:-100000-i, key:"Xbox|"+g.id, name:g.title, storeGame:g,
    description:g.description, core:g.gamePass ? "Game Pass · Modo normal" : "Xbox · Modo normal",
    cover:g.cover?.startsWith("https://store-images.s-microsoft.com/") ? g.cover : null
  }))};
}
function xboxNotice(game,{title,text,add}) {
  title("Xbox em modo normal",game.name);
  text("Salve seu progresso antes de voltar ao modo normal. O console reinicia ao trocar de modo.");
  text("Depois, abra o jogo na biblioteca do Xbox. O Bloom não troca de modo.");
  add("Voltar",popPanel);
}
