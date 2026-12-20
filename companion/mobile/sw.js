// Somente o aplicativo público. Nem respostas de API nem capas pessoais entram no cache.
const prefix='bloom-mobile-shell-',cacheName=prefix+'v1';
const shell=['','app.css','app.js','manifest.webmanifest','icon-192.png','icon-512.png','fredoka.woff2','nunito.woff2']
 .map(file=>new URL(file,self.registration.scope).href);
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell.map(url=>new Request(url,{credentials:'omit'})))));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==cacheName).map(k=>caches.delete(k))))
  .then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 const {request}=event;
 if(request.method!=='GET'||!shell.includes(request.url)||request.headers.has('Authorization'))return;
 event.respondWith(caches.open(cacheName).then(async cache=>{
  try{
   const response=await fetch(request);
   if(response.ok&&!response.redirected){
    try{await cache.put(request,response.clone());}catch{ /* Sem espaço, usar a resposta da rede. */ }
   }
   return response;
  }catch{
   return await cache.match(request)||Response.error();
  }
 }));
});
