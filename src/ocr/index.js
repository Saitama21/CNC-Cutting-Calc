const ROOT = new URL('../../vendor/ocr/',import.meta.url);
const BUNDLE = 'tesseract.min.js';
const WORKER = 'worker.min.js';
const CORE = 'tesseract-core-lstm.wasm.js';
const LANGUAGES = Object.freeze(['eng','rus','ukr']);
export const OCR_ASSETS = Object.freeze([BUNDLE,WORKER,CORE,...LANGUAGES.map(l=>`${l}.traineddata.gz`)].map(p=>new URL(p,ROOT).href));
export const OCR_CACHE = 'cnc-cutting-calc-ocr-v1';
// Built from the pinned vendor bundle; keep in sync when that bundle changes.
const ASSET_HASHES=Object.freeze({
  "tesseract.min.js": "10fff78484067759c43028a02a72d76d0b90eb17302bb23b58a9ec5410bc928b",
  "worker.min.js": "38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842",
  "tesseract-core-lstm.wasm.js": "775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687",
  "eng.traineddata.gz": "45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91",
  "rus.traineddata.gz": "f51f5edc992249ff9b70a227b22f242dfa47b2b1bbc7ae0ea74908640c101f6a",
  "ukr.traineddata.gz": "ea2789a0ad99ff84bfd252a7410a1e8661a7bc5acaa41573d23b54b71446aa4c"
});
async function validOCRResponse(url,response){
  if(!response?.ok||response.type==='opaque'||!globalThis.crypto?.subtle)return false;
  const expected=ASSET_HASHES[decodeURIComponent(new URL(url).pathname.split('/').pop())];
  if(!expected)return false;
  try {
    const digest=await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer());
    return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('')===expected;
  }catch{return false;}
}
export async function cachedOCRAssets(cacheStorage=globalThis.caches){
  if(!cacheStorage)return [];
  const valid=await Promise.all(OCR_ASSETS.map(async url=>{
    const r=await cacheStorage.match(url,{cacheName:OCR_CACHE}).catch(()=>null);
    return await validOCRResponse(url,r)?url:null;
  }));
  return valid.filter(Boolean);
}
const LOAD_TIMEOUT = 45000;
const OCR_TIMEOUT = 120000;
const MAX_INPUT = 25 * 1024 * 1024;
const MAX_PIXELS = 2_500_000;
const MAX_CANVAS_SIDE = 4096;
const GROUP_MAP = {Р:'P',М:'M',К:'K',Н:'H'};
const digits='(?:[0-9]+(?:[.,][0-9]+)?|[.,][0-9]+)';
const inline = new RegExp(`(${digits})\\s*(?:-|–|—|−|…|\\.{2,3}|до|\\bto\\b)\\s*(${digits})`,'i');
// Explicit Unicode token matching allows Latin labels and their common Cyrillic lookalikes.
const lexical = {
  vc:/(?<![\p{L}\p{N}_])(?:[VВ][cс](?![\p{L}_])|\\\/[cс](?=[ \t]*[:=]))|швидкість\s+різання|скорость\s+резания|cutting\s+speed/iu,
  fn:/(?<![\p{L}\p{N}_])F\s*[nп](?![\p{L}_])|подача\s+(?:на|за)\s+оберт|подача\s+(?:на|за)\s+оборот|feed\s+per\s+(?:rev|revolution)/iu,
  fz:/(?<![\p{L}\p{N}_])F\s*[zз](?![\p{L}_])|подача\s+(?:на|за)\s+зуб|feed\s+per\s+tooth/iu,
  ap:/(?<![\p{L}\p{N}_])[AА][pр](?![\p{L}_])|глибина\s+різання|глубина\s+резания|depth\s+of\s+cut/iu,
  ae:/(?<![\p{L}\p{N}_])[AА][eе](?![\p{L}_])|ширина\s+(?:резания|різання)|width\s+of\s+cut/iu
};
const explicitBrands = [
  [/(?<![\p{L}\p{N}])(?:sandvik[ \t]+coromant|сандвик[ \t]+коромант)(?![\p{L}\p{N}])/iu,'Sandvik Coromant'],
  [/(?<![\p{L}\p{N}])(?:korloy|корлой)(?![\p{L}\p{N}])/iu,'Korloy'],
  [/(?<![\p{L}\p{N}])(?:pramet|прамет)(?![\p{L}\p{N}])/iu,'Pramet'],
  [/(?<![\p{L}\p{N}])(?:iscar|искар)(?![\p{L}\p{N}])/iu,'Iscar'],
  [/(?<![\p{L}\p{N}])(?:mitsubishi[ \t]+materials|mitsubishi[ \t]+carbide)(?![\p{L}\p{N}])/iu,'Mitsubishi Materials'],
  [/(?<![\p{L}\p{N}])(?:kennametal|кеннаметал)(?![\p{L}\p{N}])/iu,'Kennametal'],
  [/(?<![\p{L}\p{N}])(?:sec(o|о)[ \t]+tools|tungaloy|taegutec|kyocera|walter[ \t]+tools|zcc[ .-]*ct)(?![\p{L}\p{N}])/iu,null],
];
const expectedUnits={vc:'m/min',fn:'mm/rev',fz:'mm/tooth',ap:'mm',ae:'mm'};
function readUnit(after) {
  const suffix=after.trim().replace(/^(?:\([^)]*\)|\[[^\]]*\])\s*/,'').trim();
  if (/^[mм]\s*\/\s*(?:min|мин|хв|xb)(?![\p{L}])/iu.test(suffix)) return 'm/min';
  if (/^[mм]{2}\s*\/\s*(?:rev(?:olution)?|об(?:орот|ерт)?)(?![\p{L}])/iu.test(suffix)) return 'mm/rev';
  if (/^[mм]{2}\s*\/\s*(?:tooth|зуб)(?![\p{L}])/iu.test(suffix)) return 'mm/tooth';
  if (/^[mм]{2}(?![\p{L}\s]*[/])(?=$|[^\p{L}])/iu.test(suffix)) return 'mm';
  if (/^(?:[mм]+\s*[/]|rpm|sfm|ipm|ipr|ipt|in\b|inch|[oо]б\s*[/]|")(?![\p{L}][\p{L}]*)/iu.test(suffix) || /^[mм]+\s*[/]/iu.test(suffix)) return 'unsupported';
  return '';
}
function groupsIn(value) {
  return [...new Set((value.toUpperCase().match(/(?<![\p{L}\p{N}_])[PMKNSHРМКН](?![\p{L}\p{N}_])/gu) || []).map(c=>GROUP_MAP[c]??c))];
}
/**
 * Returns a review draft, never trusted tool data. No OCR substitutions inside numbers.
 * `values` contains unambiguous candidates only; inspect all original OCR lines.
 */
export function parseLabel(input) {
  if (typeof input!=='string') throw new TypeError('Ожидается распознанный текст');
  const text=input.normalize('NFKC').trim().slice(0,16000);
  const lines=text.split(/\r?\n/).filter(line=>line.trim());
  const candidates=[];
  const warnings=[];
  const manufacturers=[...new Set(explicitBrands.flatMap(([pattern,name])=>{
    for(const line of lines){
      const hit=pattern.exec(line);
      if(!hit) continue;
      const prior=line.slice(0,hit.index).trim();
      const rest=line.slice(hit.index+hit[0].length).trim();
      if(/^(?:manufacturer|brand|производитель|изготовитель|виробник|бренд)\s*[:=–-]$/iu.test(prior)
          || (!prior && (!rest || /^[®™.,]+$/.test(rest) || /^(?:TNMG|CNMG|WNMG|DNMG|VNMG|SNMG|CCMT|DCMT|VCMT|TCMT|CCGT|MGMN|MGGN)\s*\d/i.test(rest)))) return [name??hit[0].toUpperCase()];
    }
    return [];
  }))];
  if(manufacturers.length>1) warnings.push('В тексте несколько производителей; проверьте упаковку.');

  const markings=[...new Set(text.toUpperCase().match(/\b(?:TNMG|CNMG|WNMG|DNMG|VNMG|SNMG|CCMT|DCMT|VCMT|TCMT|CCGT|MGMN|MGGN)\s*\d{4,8}(?:[ \t]*[-–][ \t]*[A-Z0-9]{1,10})?\b/g)?.map(x=>x.replace(/\s+/g,'').replace('–','-'))||[])];
  const grades=[...new Set(lines.flatMap(line=>line.match(/\b(?:PT|PC|KC|KCP|GC|IC|AC|MP|VP|TT|AH|CA|PR|T)[0-9]{2,6}[A-Z]?\b/gi)||[]).map(x=>x.toUpperCase()))];
  for(const [i,line] of lines.entries()) {
    const matches=Object.entries(lexical).flatMap(([key,pattern])=>{
      const marker=pattern.exec(line);
      return marker ? [{key,index:marker.index,after:marker.index+marker[0].length}] : [];
    }).sort((a,b)=>a.index-b.index);
    for(const [j,match] of matches.entries()) {
      let segment=line.slice(match.after,matches[j+1]?.index);
      let sourceLine=line.trim();
      const segmentPrefix=j===0 ? line.slice(0,match.index) : '';
      if(!inline.test(segment) && matches.length===1 && i+1<lines.length && !Object.values(lexical).some(r=>r.test(lines[i+1]))) {
        segment += ' '+lines[i+1];
        sourceLine+=' / '+lines[i+1].trim();
      }
      const range=segment.match(inline);
      if(!range) continue;
      const before=segment.slice(0,range.index);
      let after=segment.slice(range.index+range[0].length);
      if(!after.trim() && matches.length===1 && sourceLine===line.trim() && i+1<lines.length && readUnit(lines[i+1])){
        after+=' '+lines[i+1].trim();
        sourceLine+=' / '+lines[i+1].trim();
      }
      // Negative starts, fractional thousands and multiple ranges on one unlabelled segment must be reviewed manually.
      if(/[-–—−]\s*$/.test(before) || /[\p{L}\p{N}.,]$/u.test(before) || /^[\p{N}.,]/u.test(after) || inline.test(after) || /[.,]\d\d\d[.,]/.test(range[0])) {
        warnings.push(`Неоднозначный диапазон ${match.key}: ${line.trim()}`);
        continue;
      }
      const min=Number(range[1].replace(',','.')),max=Number(range[2].replace(',','.'));
      if(((match.key==='ap'||match.key==='ae')? min<0:min<=0) || max<min || !Number.isFinite(min+max)) {
        warnings.push(`Некорректный диапазон ${match.key}: ${line.trim()}`);
        continue;
      }
      const unit=readUnit(after);
      if((unit && unit!==expectedUnits[match.key]) || (!unit && /^[\p{L}]/u.test(after))){
        warnings.push(`Не совпадают единицы ${match.key}: ${line.trim()}`);
        continue;
      }
      // For example Vc (M, P): 60–180 m/min or ISO S Vc 30–50.
      const prefixGroups=groupsIn(segmentPrefix+' '+before);
      const suffix=after.match(/^\s*(?:[mм]\s*\/\s*(?:min|мин|хв|xb)\s*)?\(([PMKNSHРМКН, /]+)\)/iu);
      const groups=prefixGroups.length ? prefixGroups : suffix?groupsIn(suffix[1]):[];
      if (match.key==='vc' && !groups.length && /[()]|\bISO\b/i.test(segmentPrefix+' '+before+' '+after)) warnings.push(`Не прочитана группа ISO для Vc: ${line.trim()}`);
      if (!candidates.some(c=>c.field===match.key&&c.min===min&&c.max===max&&c.unit===unit&&c.groups.join(',')===groups.join(','))) candidates.push({field:match.key,min,max,groups,unit,sourceLine});
    }
  }
  const values={};
  for (const [key] of Object.entries(lexical)) {
    const rows=candidates.filter(x=>x.field===key);
    if(rows.length && rows.every(x=>x.min===rows[0].min && x.max===rows[0].max)) values[key]=[rows[0].min,rows[0].max];
    else if(rows.length>1) warnings.push(`Найдено несколько диапазонов ${key}; выберите нужную группу.`);
  }
  if(markings.length>1) warnings.push('Найдено несколько возможных маркировок.');
  if(!markings.length) warnings.push('Маркировка не прочитана уверенно. Сверьте её и введите вручную.');
  if(grades.length>1) warnings.push('Найдено несколько возможных марок сплава.');
  if(!candidates.length) warnings.push('Диапазоны не разобраны. Перепроверьте фото или введите вручную.');
  return {
    manufacturer:manufacturers.length===1?manufacturers[0]:'',
    marking:markings.length===1?markings[0]:'',
    grade:grades.length===1?grades[0]:'',
    chipbreaker:markings.length===1?(markings[0].split('-')[1]??''):'',
    groups:[...new Set(candidates.flatMap(x=>x.groups))],
    values,candidates,warnings,text,requiresConfirmation:true
  };
}

function timeout(promise,ms,label) {
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{ timer=setTimeout(()=>reject(new Error(label)),ms); })]).finally(()=>clearTimeout(timer));
}
let loader;
async function loadEngine() {
  if (!loader) loader = timeout(new Promise((resolve,reject)=>{
    const script = document.createElement('script');
    script.src=new URL(BUNDLE,ROOT).href;
    script.async=true;
    script.onerror=()=>{script.remove();reject(new Error('Пакет OCR не установлен. Откройте приложение онлайн или введите данные вручную.'));};
    script.onload=()=>globalThis.Tesseract?.createWorker ? resolve(globalThis.Tesseract) : reject(new Error('Не удалось загрузить локальное OCR.'));
    document.head.append(script);
  }),LOAD_TIMEOUT,'Не удалось загрузить модуль OCR.').catch(error=>{loader=null;throw error;});
  return loader;
}
let packPromise;
export function prepareOfflineOCR({onProgress=()=>{}}={}) {
  if (!globalThis.caches) return Promise.reject(new Error('Офлайн-кэш OCR недоступен.'));
  if (!packPromise) packPromise=(async()=>{
    const cache=await caches.open(OCR_CACHE);
    for(const [index,url] of OCR_ASSETS.entries()){
      if(!await validOCRResponse(url,await cache.match(url))){
        await cache.delete(url);
        const controller=new AbortController();
        const stop=setTimeout(()=>controller.abort(),LOAD_TIMEOUT);
        try {
          const response=await fetch(url,{signal:controller.signal,redirect:'error',cache:'reload'});
          if(!await validOCRResponse(url,response)) throw new Error('Не удалось загрузить пакет OCR. Проверьте соединение или заполните форму вручную.');
          await cache.put(url,response);
        } finally {clearTimeout(stop);}
      }
      onProgress({status:'offline-pack',progress:(index+1)/OCR_ASSETS.length});
    }
  })().finally(()=>{packPromise=null;});
  return packPromise;
}
const pointInFrame=point=>point&&['x','y'].every(axis=>typeof point[axis]==='number'&&Number.isFinite(point[axis])&&point[axis]>=0&&point[axis]<=1);
const rotationAngle = rotation => {
  if (![0,90,180,270].includes(rotation)) throw new RangeError('Поворот фото должен быть 0°, 90°, 180° или 270°.');
  return rotation*Math.PI/180;
};

/** Project normalized output coordinates back onto the four source corners TL, TR, BR, BL. */
export function labelPerspective(quad) {
  if (!Array.isArray(quad)||quad.length!==4||!quad.every(pointInFrame)) {
    throw new RangeError('Выберите четыре угла этикетки внутри фото.');
  }
  for(let i=0;i<4;i++){
    const p=quad[i],q=quad[(i+1)%4],r=quad[(i+2)%4];
    const cross=(q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x);
    if(cross<.0004 || Math.hypot(q.x-p.x,q.y-p.y)<.02) {
      throw new RangeError('Укажите углы по порядку: верхний левый, верхний правый, нижний правый, нижний левый.');
    }
  }
  const [p0,p1,p2,p3]=quad;
  const dx1=p1.x-p2.x,dx2=p3.x-p2.x,dx3=p0.x-p1.x+p2.x-p3.x;
  const dy1=p1.y-p2.y,dy2=p3.y-p2.y,dy3=p0.y-p1.y+p2.y-p3.y;
  const det=dx1*dy2-dx2*dy1;
  const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det;
  const a=p1.x-p0.x+g*p1.x,b=p3.x-p0.x+h*p3.x;
  const d=p1.y-p0.y+g*p1.y,e=p3.y-p0.y+h*p3.y;
  return (u,v)=>{
    const z=1+g*u+h*v;
    return {x:(a*u+b*v+p0.x)/z,y:(d*u+e*v+p0.y)/z};
  };
}

/** Local preview; no model downloads, network or upload. Rotation is clockwise. */
export async function prepareLabelPreview(file,{rotation=0}={}) {
  const angle=rotationAngle(rotation);
  if (!file || !(file instanceof Blob) || file.size===0 || file.size>MAX_INPUT || !/^image\/(?:png|jpeg|webp|avif|heic|heif)$/i.test(file.type)) {
    throw new TypeError('Выберите фото PNG, JPEG, WebP, AVIF или HEIC (до 25 МБ).');
  }
  const url=URL.createObjectURL(file);
  try {
    const image=await timeout(new Promise((resolve,reject)=>{
      const it=new Image();
      it.onload=()=>resolve(it);
      it.onerror=()=>reject(new Error('Браузер не смог прочитать фото. Попробуйте JPEG/PNG или ручной ввод.'));
      it.src=url;
    }),LOAD_TIMEOUT,'Не удалось прочитать фото.');
    const pixels=image.naturalWidth*image.naturalHeight;
    if (!pixels) throw new Error('На фото нет изображения.');
    const scale=Math.min(1,Math.sqrt(MAX_PIXELS/pixels),MAX_CANVAS_SIDE/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    const width=Math.max(1,Math.round(image.naturalWidth*scale));
    const height=Math.max(1,Math.round(image.naturalHeight*scale));
    canvas.width=rotation%180?height:width;
    canvas.height=rotation%180?width:height;
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx) throw new Error('Браузер не поддерживает обработку изображения.');
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.translate(canvas.width/2,canvas.height/2);
    ctx.rotate(angle);
    ctx.drawImage(image,-width/2,-height/2,width,height);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}
function selectedArea(canvas,crop,quad) {
  if(crop && quad) throw new RangeError('Выберите рамку или четыре угла, не оба варианта.');
  if(!crop && !quad) return canvas;
  const target=document.createElement('canvas'),w=canvas.width,h=canvas.height;
  if(crop){
    const {x,y,width,height}=crop;
    if(!pointInFrame(crop)||!Number.isFinite(width)||!Number.isFinite(height)
       ||width<.02||height<.02||x+width>1.0000000001||y+height>1.0000000001) {
      throw new RangeError('Рамка должна быть внутри фото и охватывать этикетку.');
    }
    target.width=Math.max(1,Math.round(w*width));
    target.height=Math.max(1,Math.round(h*height));
    target.getContext('2d',{alpha:false}).drawImage(canvas,w*x,h*y,w*width,h*height,0,0,target.width,target.height);
    return target;
  }
  const project=labelPerspective(quad);
  const edge=(a,b)=>Math.hypot((quad[a].x-quad[b].x)*w,(quad[a].y-quad[b].y)*h);
  const targetW=Math.max(edge(0,1),edge(3,2)),targetH=Math.max(edge(0,3),edge(1,2));
  const scale=Math.min(1,Math.sqrt(MAX_PIXELS/(targetW*targetH)),MAX_CANVAS_SIDE/Math.max(targetW,targetH));
  const pw=target.width=Math.max(2,Math.round(targetW*scale)),ph=target.height=Math.max(2,Math.round(targetH*scale));
  const ctx=target.getContext('2d',{alpha:false});
  const src=canvas.getContext('2d').getImageData(0,0,w,h).data;
  const image=ctx.createImageData(pw,ph);
  for(let v=0;v<ph;v++) for(let u=0;u<pw;u++){
    const p=project(u/(pw-1),v/(ph-1));
    const x=Math.max(0,Math.min(w-1,p.x*(w-1))),y=Math.max(0,Math.min(h-1,p.y*(h-1)));
    const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(x0+1,w-1),y1=Math.min(y0+1,h-1);
    const tx=x-x0,ty=y-y0,k=(v*pw+u)*4;
    const i00=(y0*w+x0)*4,i10=(y0*w+x1)*4,i01=(y1*w+x0)*4,i11=(y1*w+x1)*4;
    for(let c=0;c<3;c++) {
      image.data[k+c]=(1-ty)*((1-tx)*src[i00+c]+tx*src[i10+c])+ty*((1-tx)*src[i01+c]+tx*src[i11+c]);
    }
    image.data[k+3]=255;
  }
  ctx.putImageData(image,0,0);
  return target;
}

// The portrait crop is a secondary read, not a substitute for the full photo.
function centeredDraft(canvas, tight=false, whole=false) {
  const portrait=canvas.width/canvas.height<0.88;
  const trim=!whole && portrait && canvas.width>=700;
  const [x,y,w,h]=!trim?[0,0,1,1]:tight?[.353,.224,.32,.621]:[.335,.199,.35,.66];
  const target=document.createElement('canvas');
  const cropWidth=canvas.width*w, cropHeight=canvas.height*h;
  const scale=Math.min(2,Math.sqrt(MAX_PIXELS/(cropWidth*cropHeight)),MAX_CANVAS_SIDE/Math.max(cropWidth,cropHeight));
  target.width=Math.round(cropWidth*scale);
  target.height=Math.round(cropHeight*scale);
  const c=target.getContext('2d',{willReadFrequently:true});
  c.drawImage(canvas,x*canvas.width,y*canvas.height,cropWidth,cropHeight,0,0,target.width,target.height);
  const bitmap=c.getImageData(0,0,target.width,target.height);
  const d=bitmap.data, brightness=new Uint32Array(256);
  for(let i=0;i<d.length;i+=4) brightness[(d[i]*77+d[i+1]*150+d[i+2]*29)>>8]++;
  function percentile(frac) {
    let sum=0;
    for(let i=0;i<256;i++) {sum+=brightness[i];if(sum>=target.width*target.height*frac)return i;}
    return 255;
  }
  const lo=percentile(.15),hi=percentile(.89);
  const stretch=hi-lo>35?255/(hi-lo):1;
  for(let i=0;i<d.length;i+=4){
    const l=(d[i]*77+d[i+1]*150+d[i+2]*29)>>8;
    const v=stretch===1?l:Math.max(0,Math.min(255,(l-lo)*stretch));
    d[i]=d[i+1]=d[i+2]=v;
  }
  c.putImageData(bitmap,0,0);
  return target;
}

export async function recognizeLabel(file,{onProgress=()=>{},rotation=0,crop,quad}={}) {
  const canvas=selectedArea(await prepareLabelPreview(file,{rotation}),crop,quad);
  await prepareOfflineOCR({onProgress});
  const engine=await loadEngine();
  let worker;
  let timedOut=false;
  try {
    const ready=engine.createWorker([...LANGUAGES],1,{
      workerPath:new URL(WORKER,ROOT).href,corePath:new URL(CORE,ROOT).href,
      langPath:ROOT.href.replace(/\/$/,''),
      workerBlobURL:false,gzip:true,logger:onProgress
    }).then(value=>{
      if(timedOut){void value.terminate();throw new Error('Время инициализации OCR истекло.');}
      worker=value;
      return value;
    });
    await timeout(ready,LOAD_TIMEOUT,'Не удалось запустить локальное OCR.');
    await worker.setParameters({tessedit_pageseg_mode:'11',preserve_interword_spaces:'1'});
    const started=Date.now();
    const read = async (subject, ocrVariant) => {
      const result=await timeout(worker.recognize(subject),Math.max(1,OCR_TIMEOUT-(Date.now()-started)),
        'Время распознавания истекло. Введите данные вручную или попробуйте более чёткое фото.');
      return {...parseLabel(result.data.text),confidence:result.data.confidence,ocrVariant};
    };
    const full=await read(canvas,'full');
    if (full.marking && full.grade && full.candidates.length>=3) return full;
    // A bounded fallback reads the label as one block, then (for full portrait photos)
    // uses sparse text recognition on a tighter center crop. All accepted fields remain drafts.
    const reads=[full];
    const evidence=d=>d.marking||d.grade||d.manufacturer||d.candidates.length;
    const tryPass=async (mode,tight)=>{
      if(Date.now()-started>=OCR_TIMEOUT) return;
      try{
        await worker.setParameters({tessedit_pageseg_mode:mode});
        const alt=await read(centeredDraft(canvas,tight,Boolean(crop||quad)),'contrast');
        if(evidence(alt)) reads.push(alt);
      }catch{/* keep the already-completed reading */}
    };
    await tryPass('6',false);
    if(!crop && !quad && canvas.width>=700 && canvas.width/canvas.height<.88 && !reads.some(d=>d.marking)) await tryPass('11',true);
    if(reads.length===1) return full;
    const merged=parseLabel(reads.map(d=>d.text).filter(Boolean).join('\n\n'));
    return {...merged,confidence:Math.min(...reads.map(d=>d.confidence)),ocrVariant:'full+contrast'};
  } finally {
    timedOut=true;
    await worker?.terminate();
  }
}
