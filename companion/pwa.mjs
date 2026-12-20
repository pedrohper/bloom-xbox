import {readFileSync} from 'node:fs';

const files=new Map([
 ['','text/html; charset=utf-8'],['app.js','text/javascript; charset=utf-8'],
 ['app.css','text/css; charset=utf-8'],['manifest.webmanifest','application/manifest+json'],
 ['sw.js','text/javascript; charset=utf-8'],['icon-192.png','image/png'],['icon-512.png','image/png'],
 ['fredoka.woff2','font/woff2'],['nunito.woff2','font/woff2']
]);

export function mobileFile(path,res){
 if(path==='/mobile'){
  res.writeHead(308,{Location:'/mobile/'}).end();
  return true;
 }
 if(!path.startsWith('/mobile/'))return false;
 const name=path.slice(8),mime=files.get(name);
 if(!mime)return false;
 const file=mime==='font/woff2'?'../src/RetroHub.Xbox/Web/'+name:'./mobile/'+(name||'index.html');
 try{
  const asset=readFileSync(new URL(file,import.meta.url));
  res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache'}).end(asset);
 }catch{res.writeHead(503).end();}
 return true;
}
