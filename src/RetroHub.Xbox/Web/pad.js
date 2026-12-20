// Nomes dos botões na tela. As chaves seguem a posição no controle do Xbox.
const padNames = {
  xbox: {a:"A", b:"B", x:"X", y:"Y", lb:"LB", rb:"RB", lt:"LT", rt:"RT", view:"View", menu:"Menu"},
  playstation: {a:"✕", b:"○", x:"□", y:"△", lb:"L1", rb:"R1", lt:"L2", rt:"R2", view:"Create", menu:"Options"},
  nintendo: {a:"B", b:"A", x:"Y", y:"X", lb:"L", rb:"R", lt:"ZL", rt:"ZR", view:"−", menu:"+"},
  keyboard: {a:"Enter", b:"Esc", x:"X", y:"Y", lb:"Q", rb:"E", lt:"PgUp", rt:"PgDn", view:"F2", menu:"F10"}
};
const padLabels = {auto:"Automático", xbox:"Xbox", playstation:"PlayStation", nintendo:"Nintendo"};
// The controller belongs to the console, not to a profile.
let padChoice = "auto", padSeen = "xbox", padModel = "";
function padFamily() {
  return padSeen === "keyboard" || padChoice === "auto" ? padSeen : padChoice;
}
function keyName(key) { return padNames[padFamily()][key]; }
function paintKeys() {
  const family = padFamily();
  document.documentElement.dataset.pad = family;
  for (const el of document.querySelectorAll("[data-key]")) el.textContent = padNames[family][el.dataset.key];
}
function usePad(family, model) {
  if (!padNames[family]) family = "xbox";
  if (model !== undefined) padModel = model;
  if (family === padSeen) return;
  padSeen = family;
  paintKeys();
}
function choosePad(choice) {
  padChoice = padLabels[choice] ? choice : "auto";
  paintKeys();
}
const padToken = /(?<![\p{L}\d])(LB|RB|LT|RT|View|Menu|[ABXY])(?![\p{L}\d])/u;
// Monta uma dica trocando cada nome de botão pelo do controle em uso.
function hint(el, text) {
  const parts = text.split(padToken).map((part, i) => {
    if (i % 2 === 0) return part;
    const key = document.createElement("kbd");
    key.dataset.key = part.toLowerCase();
    key.textContent = keyName(key.dataset.key);
    return key;
  });
  el.replaceChildren(...parts.filter(part => part !== ""));
  return el;
}
// Avisos em texto puro não têm desenho. No PlayStation, dizer o nome do símbolo.
const padWords = {a:"Cruz", b:"Círculo", x:"Quadrado", y:"Triângulo"};
function hintText(text) {
  return text.split(padToken).map((part, i) => {
    if (i % 2 === 0) return part;
    const key = part.toLowerCase();
    return padFamily() === "playstation" && padWords[key] || keyName(key);
  }).join("");
}
