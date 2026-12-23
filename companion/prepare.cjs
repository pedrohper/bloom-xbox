// Build the private SSD index. Never commit the resulting file or its host QR.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const qrSvg=require('./qr.cjs');
const {BLOOM_DATA:dir,BLOOM_IP:ip,BLOOM_PORT:port="8197"}=process.env;
const [input,arcadeFile,output]=process.argv.slice(2);
const url="http://"+ip+":"+port+"/";
fs.mkdirSync(dir,{recursive:true,mode:0o700});
const keyFile=path.join(dir,"pairing-key");
if(!fs.existsSync(keyFile))fs.writeFileSync(keyFile,crypto.randomBytes(32).toString("hex"),{mode:0o600,flag:"wx"});
const index=JSON.parse(fs.readFileSync(input)),games=JSON.parse(fs.readFileSync(arcadeFile));
const privateUrl=process.env.BLOOM_TLS_PORT?"https://"+ip+":"+process.env.BLOOM_TLS_PORT+"/":url;
if(process.env.BLOOM_TLS_PORT||ip==="127.0.0.1"){
 const ownerFile=path.join(dir,"management-key");
 if(!fs.existsSync(ownerFile))fs.writeFileSync(ownerFile,crypto.randomBytes(32).toString("hex"),{mode:0o600,flag:"wx"});
 const ownerQR=path.join(dir,"gerenciar.svg");
 fs.writeFileSync(ownerQR,qrSvg(privateUrl+"#"+fs.readFileSync(ownerFile,"utf8").trim()),{mode:0o600});
 fs.chmodSync(ownerQR,0o600);
}
const favoritesFile=path.join(dir,"favorites-key");
if(!fs.existsSync(favoritesFile))fs.writeFileSync(favoritesFile,crypto.randomBytes(32).toString("hex"),{mode:0o600,flag:"wx"});
const privateQR=path.join(dir,"organizar.svg");
fs.writeFileSync(privateQR,qrSvg(privateUrl+"#"+fs.readFileSync(keyFile,"utf8").trim()),{mode:0o600});
fs.chmodSync(privateQR,0o600);
index.party={url,qr:"data:image/svg+xml;base64,"+Buffer.from(qrSvg(url)).toString("base64")};
index.tips={};
const systems=["Super Nintendo","Nintendo (NES)","Nintendo 64","Game Boy Color","Game Boy Advance","Mega Drive","Master System","PlayStation 2","Nintendo Wii","Nintendo GameCube","PlayStation Portable","Nintendo DS","PlayStation","Dreamcast"];
const folders="Snes NES N64 GameboyColor GameboyAdvanced SegaGenesis MasterSystem ps2 Wii GameCube PSP NDS PS1 Dreamcast".split(" ");
for(const g of games){
 const folder=folders[systems.indexOf(g.system)];
 if(!folder)continue;
 for(const stem of g.versions){
  const key=folder+"|"+stem;
  if(g.players||g.genre!=="Outros")index.tags[key]=[g.players||index.tags[key]?.[0]||0,g.genre==="Outros"?index.tags[key]?.[1]||"":g.genre,index.tags[key]?.[2]||[]];
  if(g.controls&&!g.controls.startsWith("Consulte o mapeamento"))index.tips[key]=g.controls;
 }
}
const serialized=JSON.stringify(index);
if(Buffer.byteLength(serialized)>4194304)throw Error("Índice excede 4 MiB");
fs.writeFileSync(output,serialized,{mode:0o600});
// Só os jogos comprados do Switch entram no sorteio e na fila.
const natives={};
require("node:vm").runInNewContext(fs.readFileSync(path.join(__dirname,"../src/RetroHub.Xbox/Web/nativos.js"),"utf8"),{window:natives});
require("node:vm").runInNewContext(fs.readFileSync(path.join(__dirname,"../src/RetroHub.Xbox/Web/lojas.js"),"utf8"),{window:natives});
const xboxGames=natives.LOJAS.jogos.filter(g=>g.system==="Xbox Series"&&g.players>=2);
const switchGames=natives.NATIVOS.filter(g=>g.comprado).map(g=>({title:g.nome,system:"Nintendo Switch",players:g.jogadores,id:"switch-"+g.titleId}));
fs.writeFileSync(path.join(dir,"catalog.json"),JSON.stringify([...games,...switchGames,...xboxGames].map(({title,system,players,id,versions})=>({title,system,players,hub:id,versions}))),{mode:0o600});
console.log(Buffer.byteLength(serialized),Object.keys(index.tags).length,Object.keys(index.tips).length);
