// Build the private SSD index. Never commit the resulting file or its host QR.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const QR=require(process.env.BLOOM_QR || "qrcode-terminal/vendor/QRCode");
const {BLOOM_DATA:dir,BLOOM_IP:ip,BLOOM_PORT:port="8197"}=process.env;
const [input,arcadeFile,output]=process.argv.slice(2);
const url="http://"+ip+":"+port+"/";
fs.mkdirSync(dir,{recursive:true,mode:0o700});
const keyFile=path.join(dir,"pairing-key");
if(!fs.existsSync(keyFile))fs.writeFileSync(keyFile,crypto.randomBytes(32).toString("hex"),{mode:0o600,flag:"wx"});
function qrSvg(link){
 const q=new QR(-1,0);q.addData(link);q.make();
 const size=q.modules.length+8;
 const cells=q.modules.map((row,y)=>row.map((on,x)=>on?"M"+(x+4)+" "+(y+4)+"h1v1h-1z":"").join("")).join("");
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+(size*8)+'" height="'+(size*8)+'" viewBox="0 0 '+size+' '+size+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+cells+'"/></svg>';
 return svg;
}
const index=JSON.parse(fs.readFileSync(input)),games=JSON.parse(fs.readFileSync(arcadeFile));
const privateQR=path.join(dir,"organizar.svg");
fs.writeFileSync(privateQR,qrSvg(url+"#"+fs.readFileSync(keyFile,"utf8").trim()),{mode:0o600});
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
fs.writeFileSync(path.join(dir,"catalog.json"),JSON.stringify(games.map(({title,system,players})=>({title,system,players}))),{mode:0o600});
console.log(Buffer.byteLength(serialized),Object.keys(index.tags).length,Object.keys(index.tips).length);
