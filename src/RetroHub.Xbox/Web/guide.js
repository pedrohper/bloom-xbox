"use strict";
const guideSteps = [
  {icon:"wave", name:"Conheça o Bloom", lines:[
    ["library","Sua Biblioteca reúne os jogos do SSD, do Switch e do Xbox."],
    ["star","Aperte X em um jogo para guardar nos favoritos."]]},
  {icon:"pad", name:"Jogos e emuladores", lines:[
    ["drive","“Neste aparelho” abre os jogos do SSD nos emuladores."],
    ["library","“Biblioteca completa” mostra também o que abre no Switch ou no Xbox em modo normal."]]},
  {icon:"people", name:"Quem vai jogar?", lines:[
    ["check","O Bloom sempre pergunta ao iniciar."],
    ["star","Cada perfil tem seus favoritos e histórico."],
    ["people","Para trocar, aperte ↑ no Início."]]},
  {icon:"save", name:"Saves e sincronização", lines:[
    ["save","Salve dentro do jogo. O último backup aparece em Ajustes › Sistema e SSD."],
    ["warning","Os emuladores compartilham os saves entre os perfis deste Xbox."]]},
  {icon:"exit", name:"Controle e saída", lines:[
    ["pad","A abre, B volta e View mostra a ficha."],
    ["save","Para sair, salve e feche o jogo pelo menu do emulador. O Bloom volta sozinho para a tela."]]},
  {icon:"confetti", name:"Festa pelo celular", lines:[
    ["globe","Abra a Festa e leia o QR Code na mesma rede Wi-Fi."],
    ["confetti","No celular dá para acompanhar o placar e pedir convite para votar."]]}
];
function openGuide() {
  remember("guideSeen",true);
  const step=readValue("guideStep",0);
  showPanel("guide",Number.isInteger(step)&&guideSteps[step]?step:0);
}
function guideMove(state,delta) {
  const next=state.data+delta;
  if(next<0)return popPanel();
  remember("guideStep",next%guideSteps.length);
  if(next===guideSteps.length)return popPanel();
  state.data=next;
  state.index=0;
  renderPanel();
}
function guideCover(current) {
  const figure=label("div",""), dots=label("div","");
  figure.className="guide-figure";
  figure.append(glyph(guideSteps[current].icon));
  dots.className="guide-dots";
  dots.append(...guideSteps.map((_,i)=>{
    const dot=label("i","");
    dot.classList.toggle("current",i===current);
    dot.classList.toggle("done",i<current);
    return dot;
  }));
  return [figure,dots];
}
function guideLine([icon,value]) {
  const line=label("div","");
  line.className="guide-line";
  line.append(glyph(icon),hint(label("p",""),value));
  return line;
}
function renderGuide(state,{title,side,list,add}) {
  const current=state.data, step=guideSteps[current];
  title(step.name,(current+1)+" de "+guideSteps.length);
  side.append(...guideCover(current));
  const lines = guestSaves && current===3 ? [step.lines[0],
    ["people","Os saves de convidados ficam no SSD. No PS2, todos usam os mesmos saves."]] : step.lines;
  list.append(...lines.map(guideLine));
  add(current===guideSteps.length-1?"Concluir":"Próximo",()=>guideMove(state,1));
  add("Agora não",popPanel);
}
