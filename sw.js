importScripts('./offline-assets.js');
const scope=new URL(self.registration.scope);
const prefix='cnc-cutting-calc:'+scope.pathname+':';
const cacheName=prefix+self.CNC_ASSET_VERSION;
const asUrl=p=>new URL(p,scope).href;
const allow=new Map(Object.entries(self.CNC_ASSET_INTEGRITY).map(([p,digest])=>[asUrl(p),digest]));
async function fetchVerified(url) {
  const response=await fetch(new Request(url,{cache:'reload',redirect:'error'}));
  if(!response.ok)throw new Error('Missing release asset: '+url);
  const bytes=await response.clone().arrayBuffer();
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const hex=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
  if(hex!==allow.get(url))throw new Error('Mismatched release asset: '+url);
  return response;
}
self.addEventListener('install',e=>e.waitUntil((async()=>{
  // Verify every response before creating the new snapshot. A rolling deploy
  // cannot activate a cache assembled from two builds.
  const assets=await Promise.all([...allow.keys()].map(async url=>[url,await fetchVerified(url)]));
  const c=await caches.open(cacheName);
  try {await Promise.all(assets.map(([url,response])=>c.put(url,response)));}
  catch(error){await caches.delete(cacheName);throw error;}
  // No skipWaiting: currently open pages retain the old worker and assets.
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  await self.clients.claim();
  for(const k of await caches.keys()) if(k.startsWith(prefix)&&k!==cacheName) await caches.delete(k);
})()));
self.addEventListener('message',e=>{
  if(e.data==='cnc-build-version')e.ports[0]?.postMessage(self.CNC_ASSET_VERSION);
  if(e.data==='cnc-offline-readiness'&&e.ports[0])e.waitUntil((async()=>{
    const ready=await Promise.all([...allow.keys()].map(url=>caches.match(url,{cacheName}).catch(()=>null)));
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
    const url=navigation?asUrl('./index.html'):u.href, cache=await caches.open(cacheName);
    const cached=await cache.match(url);
    if(cached)return cached;
    try{const response=await fetchVerified(url);await cache.put(url,response.clone());return response;}
    catch{return new Response('Ресурс этой версии недоступен.',{status:503});}
  })());
});
