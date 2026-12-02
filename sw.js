importScripts('./offline-assets.js');
const scope=new URL(self.registration.scope);
const prefix='cnc-cutting-calc:'+scope.pathname+':';
const cacheName=prefix+self.CNC_ASSET_VERSION;
const asUrl=p=>new URL(p,scope).href;
const allow=new Set(self.CNC_ASSETS.map(asUrl));
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const c=await caches.open(cacheName);
  await c.addAll([...allow].map(u=>new Request(u,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  await self.clients.claim();
  for(const k of await caches.keys()) if(k.startsWith(prefix)&&k!==cacheName) await caches.delete(k);
})()));
self.addEventListener('message',e=>{
  if(e.data==='cnc-build-version')e.ports[0]?.postMessage(self.CNC_ASSET_VERSION);
  if(e.data==='cnc-offline-readiness'&&e.ports[0])e.waitUntil((async()=>{
    const ready=await Promise.all([...allow].map(url=>caches.match(url,{cacheName}).catch(()=>null)));
    e.ports[0].postMessage({state:ready.every(r=>r?.ok)?'ready':'missing'});
  })());
});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname))return;
  const navigation=e.request.mode==='navigate'&&[scope.pathname,new URL('index.html',scope).pathname].includes(u.pathname);
  if(!navigation&&u.pathname.startsWith(new URL('vendor/ocr/',scope).pathname)){
    e.respondWith(caches.open('cnc-cutting-calc-ocr-v1').then(async c=>(await c.match(e.request))||fetch(e.request)));return;
  }
  if(!navigation&&!allow.has(u.href))return;
  e.respondWith((async()=>{
    const cached=await caches.match(navigation?asUrl('./index.html'):u.href,{cacheName});
    return cached||fetch(e.request);
  })());
});
