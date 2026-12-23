"use strict";
// Os catálogos usam nomes de gênero diferentes. Cada um cai em uma ou mais prateleiras da seção Gêneros.
const GENRES = [
  {name:"Ação", icon:"gAction", a:"#e8453c", b:"#7a1220", from:["Ação","Ação e aventura","Arena online"]},
  {name:"Aventura", icon:"gAdventure", a:"#2f9e6b", b:"#0f4534", from:["Aventura","Ação e aventura"]},
  {name:"Plataforma", icon:"gPlatform", a:"#f28a1c", b:"#8f3a05", from:["Plataforma"]},
  {name:"RPG", icon:"gRpg", a:"#7a5cf0", b:"#2f1f78", from:["RPG"]},
  {name:"Luta", icon:"gFight", a:"#d6336c", b:"#5c0f33", from:["Luta"]},
  {name:"Corrida", icon:"gRace", a:"#3d4a5f", b:"#141a26", from:["Corrida"]},
  {name:"Nave", icon:"gShip", a:"#2f7df0", b:"#122f73", from:["Nave"]},
  {name:"Tiro", icon:"gShooter", a:"#5b7a3a", b:"#222f14", from:["Tiro"]},
  {name:"Esporte", icon:"gSport", a:"#25a244", b:"#0b4a1f", from:["Esporte"]},
  {name:"Puzzle", icon:"gPuzzle", a:"#19a3b8", b:"#0b4753", from:["Puzzle","Quebra-cabeça"]},
  {name:"Estratégia", icon:"gStrategy", a:"#a8773a", b:"#46290d", from:["Estratégia"]},
  {name:"Simulação", icon:"gSimulation", a:"#4d8fd1", b:"#1b3f66", from:["Simulação","Voo"]},
  {name:"Festa e família", icon:"gParty", a:"#ec5aa0", b:"#7d1c56", from:["Festa","Família"]},
  {name:"Música", icon:"gMusic", a:"#b04ae0", b:"#4a1470", from:["Ritmo"]},
  {name:"Cartas e tabuleiro", icon:"gCards", a:"#b3392f", b:"#4d120e", from:["Cartas e tabuleiro"]},
  {name:"Educativo", icon:"gLearn", a:"#3aa0a0", b:"#124545", from:["Educativo"]},
  {name:"Outros", icon:"gOther", a:"#6b7688", b:"#2a303c", from:["","Outros","Clássicos","Pinball"]}
];
const inGenre = (genre, game) => genre.from.includes(game.tags?.[1] || game.genre || "");
const genreShelves = list => GENRES.map(genre => ({...genre, genre:true, games:list.filter(g => inGenre(genre, g))}))
  .filter(shelf => shelf.games.length);
