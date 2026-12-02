const ROOT = new URL('../../vendor/ocr/',import.meta.url);
const BUNDLE = 'tesseract.min.js';
const WORKER = 'worker.min.js';
const CORE = 'tesseract-core-lstm.wasm.js';
const LANGUAGES = Object.freeze(['eng','rus','ukr']);
export const OCR_ASSETS = Object.freeze([BUNDLE,WORKER,CORE,...LANGUAGES.map(l=>`${l}.traineddata.gz`)].map(p=>new URL(p,ROOT).href));
export const OCR_CACHE = 'cnc-cutting-calc-ocr-v1';
const LOAD_TIMEOUT = 45000;
const OCR_TIMEOUT = 120000;
const MAX_INPUT = 25 * 1024 * 1024;
const MAX_PIXELS = 2_500_000;
const GROUP_MAP = {Р:'P',М:'M',К:'K',Н:'H'};
const digits='(?:[0-9]+(?:[.,][0-9]+)?|[.,][0-9]+)';
const inline = new RegExp(`(${digits})\\s*(?:-|–|—|−|…|\\.{2,3}|до|\\bto\\b)\\s*(${digits})`,'i');
// Explicit Unicode token matching allows Latin labels and their common Cyrillic lookalikes.
const lexical = {
  vc:/(?<![\p{L}\p{N}_])(?:[VВ][cс](?![\p{L}_])|\\\/[cс](?=[ \t]*[:=]))|швидкість\s+різання|скорость\s+резания|cutting\s+speed/iu,
  fn:/(?<![\p{L}\p{N}_])F\s*[nп](?![\p{L}_])|подача\s+(?:на|за)\s+оберт|подача\s+(?:на|за)\s+оборот|feed\s+per\s+(?:rev|revolution)/iu,
  fz:/(?<![\p{L}\p{N}_])F\s*[zз](?![\p{L}_])|подача\s+(?:на|за)\s+зуб|feed\s+per\s+tooth/iu,
  ap:/(?<![\p{L}\p{N}_])[AА][pр](?![\p{L}_])|глибина\s+різання|глубина\s+резания|depth\s+of\s+cut/iu
};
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
  const markings=[...new Set(text.toUpperCase().match(/\b(?:TNMG|CNMG|WNMG|DNMG|VNMG|SNMG|CCMT|DCMT|VCMT|TCMT|CCGT|MGMN|MGGN)\s*\d{4,8}(?:[ \t]*[-–][ \t]*[A-Z0-9]{1,10})?\b/g)?.map(x=>x.replace(/\s+/g,'').replace('–','-'))||[])];
  const grades=[...new Set(lines.flatMap(line=>line.match(/\b(?:PT|PC|KC|KCP|GC|IC|AC|MP|VP|TT|AH|CA|PR|T)[0-9]{2,6}[A-Z]?\b/gi)||[]).map(x=>x.toUpperCase()))];
  for(const [i,line] of lines.entries()) {
    const matches=Object.entries(lexical).flatMap(([key,pattern])=>{
      const marker=pattern.exec(line);
      return marker ? [{key,index:marker.index,after:marker.index+marker[0].length}] : [];
    }).sort((a,b)=>a.index-b.index);
    for(const [j,match] of matches.entries()) {
      let segment=line.slice(match.after,matches[j+1]?.index);
      const segmentPrefix=j===0 ? line.slice(0,match.index) : '';
      if(!inline.test(segment) && matches.length===1 && i+1<lines.length && !Object.values(lexical).some(r=>r.test(lines[i+1]))) {
        segment += ' '+lines[i+1];
      }
      const range=segment.match(inline);
      if(!range) continue;
      const before=segment.slice(0,range.index);
      const after=segment.slice(range.index+range[0].length);
      // Negative starts, fractional thousands and multiple ranges on one unlabelled segment must be reviewed manually.
      if(/[-–—−]\s*$/.test(before) || inline.test(after) || /[.,]\d\d\d[.,]/.test(range[0])) {
        warnings.push(`Неоднозначный диапазон ${match.key}: ${line.trim()}`);
        continue;
      }
      const min=Number(range[1].replace(',','.')),max=Number(range[2].replace(',','.'));
      if((match.key==='ap'? min<0:min<=0) || max<min || !Number.isFinite(min+max)) {
        warnings.push(`Некорректный диапазон ${match.key}: ${line.trim()}`);
        continue;
      }
      // For example Vc (M, P): 60–180 m/min or ISO S Vc 30–50.
      const prefixGroups=groupsIn(segmentPrefix+' '+before);
      const suffix=after.match(/^\s*(?:[mм]\s*\/\s*(?:min|мин|хв|xb)\s*)?\(([PMKNSHРМКН, /]+)\)/iu);
      const groups=prefixGroups.length ? prefixGroups : suffix?groupsIn(suffix[1]):[];
      if (match.key==='vc' && !groups.length && /[()]|\bISO\b/i.test(segmentPrefix+' '+before+' '+after)) warnings.push(`Не прочитана группа ISO для Vc: ${line.trim()}`);
      candidates.push({field:match.key,min,max,groups,sourceLine:line.trim()});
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
    marking:markings.length===1?markings[0]:'',
    grade:grades.length===1?grades[0]:'',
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
      if(!await cache.match(url)){
        const controller=new AbortController();
        const stop=setTimeout(()=>controller.abort(),LOAD_TIMEOUT);
        try {
          const response=await fetch(url,{signal:controller.signal,redirect:'error'});
          if(!response.ok || response.type==='opaque' || /^text\/html/i.test(response.headers.get('content-type') || '')) throw new Error('Не удалось загрузить пакет OCR. Проверьте соединение или заполните форму вручную.');
          await cache.put(url,response);
        } finally {clearTimeout(stop);}
      }
      onProgress({status:'offline-pack',progress:(index+1)/OCR_ASSETS.length});
    }
  })().finally(()=>{packPromise=null;});
  return packPromise;
}
async function decode(file) {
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
    const scale=Math.min(1,Math.sqrt(MAX_PIXELS/pixels));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx) throw new Error('Браузер не поддерживает обработку изображения.');
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}
export async function recognizeLabel(file,{onProgress=()=>{}}={}) {
  const canvas=await decode(file);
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
    const result=await timeout(worker.recognize(canvas),OCR_TIMEOUT,'Время распознавания истекло. Введите данные вручную или попробуйте более чёткое фото.');
    return {...parseLabel(result.data.text),confidence:result.data.confidence};
  } finally {
    timedOut=true;
    await worker?.terminate();
  }
}
