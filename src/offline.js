import {OCR_ASSETS, cachedOCRAssets} from './ocr/index.js';

function askController(controller, timeout=1500){
  if(!controller||typeof MessageChannel!=='function')return Promise.resolve(null);
  return new Promise(resolve=>{
    const {port1,port2}=new MessageChannel();
    function done(value){clearTimeout(timer);port1.close();resolve(value)}
    const timer=setTimeout(()=>done(null),timeout);
    port1.onmessage=({data})=>done(data?.state==='ready'||data?.state==='missing'?data:null);
    try{controller.postMessage('cnc-offline-readiness',[port2]);}
    catch{port2.close();done(null)}
  });
}

export async function offlineReadiness({worker=globalThis.navigator?.serviceWorker,cacheStorage=globalThis.caches}={}){
  if(!worker||!cacheStorage)return {core:'unavailable',ocr:'unavailable'};
  const [core,ocr]=await Promise.all([
    askController(worker.controller).then(value=>value?.state??(worker.controller?'unknown':'pending')),
    cachedOCRAssets(cacheStorage)
  ]);
  return {core,ocr:ocr.length===OCR_ASSETS.length?'ready':'missing',ocrCached:ocr.length,ocrTotal:OCR_ASSETS.length};
}
