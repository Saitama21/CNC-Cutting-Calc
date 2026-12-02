/** Durable local PWA data. All import records are checked before opening a write transaction. */
export const DB_NAME = 'cnc-cutting-calc';
export const DB_VERSION = 2;
export const SCHEMA_VERSION = 1;
export const STORES = Object.freeze(['tools','modes','profiles','history','photos','settings']);
export const HISTORY_LIMIT = 200;
const MAX_RECORDS = 3000;
const MAX_IMPORT_CHARS = 25 * 1024 * 1024;
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const idFormat = /^[a-zA-Z0-9_:.@-]{1,128}$/;
const forbidden = new Set(['__proto__','prototype','constructor']);
const isObject = x => x !== null && typeof x === 'object' && [Object.prototype,null].includes(Object.getPrototypeOf(x));
const isFiniteNumber = x => typeof x === 'number' && Number.isFinite(x);
const photoURL = /^data:image\/(?:png|jpeg|webp|avif);base64,([a-z\d+/]+={0,2})$/i;
const assertStore = store => { if (!STORES.includes(store)) throw new TypeError('Неизвестный раздел'); };
const safeId = x => typeof x === 'string' && idFormat.test(x) && !forbidden.has(x);
const typeError = message => { throw new TypeError(message); };

function checkedJSON(value, depth = 0) {
  if (depth > 12) typeError('Данные вложены слишком глубоко');
  if (typeof value === 'string') {
    if (value.length > MAX_PHOTO_BYTES * 4 / 3 + 32) typeError('Слишком длинное поле');
    return value;
  }
  if (value === null || typeof value === 'boolean' || isFiniteNumber(value)) return value;
  if (Array.isArray(value)) {
    if (value.length > MAX_RECORDS) typeError('Слишком много элементов');
    return value.map(v => checkedJSON(v, depth + 1));
  }
  if (!isObject(value) || Object.keys(value).length > 100) typeError('Неподдерживаемый тип данных');
  return Object.fromEntries(Object.entries(value).map(([k,v]) => {
    if (forbidden.has(k)) typeError('Недопустимый ключ');
    return [k, checkedJSON(v, depth + 1)];
  }));
}
function requireName(value) {
  return typeof value === 'string' && !!value.trim() && value.length <= 400;
}
function positive(x, allowZero = false) {
  return isFiniteNumber(x) && (allowZero ? x >= 0 : x > 0);
}
function normalize(store, value, imported = false) {
  assertStore(store);
  if (!isObject(value)) typeError('Запись должна быть объектом');
  const record = checkedJSON(value);
  if (!imported && record.id == null) record.id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  if (!safeId(record.id)) typeError('Недопустимый ID записи');
  if (record.createdAt != null && !positive(record.createdAt, true)) typeError('Некорректное время записи');
  if (record.updatedAt != null && !positive(record.updatedAt, true)) typeError('Некорректное время записи');
  record.createdAt ??= Date.now();
  record.updatedAt = imported ? (record.updatedAt ?? record.createdAt) : Date.now();
  for (const key of ['photoId','toolPhotoId','packagingPhotoId','profileId','toolId','materialId']) {
    if (record[key] != null && !safeId(record[key])) typeError('Недопустимая ссылка в записи');
  }
  if (store === 'tools') {
    if (!requireName(record.label ?? record.name ?? record.marking)) typeError('Укажите маркировку инструмента');
    if (record.category != null && (typeof record.category !== 'string' || !/^[a-z][a-z-]{0,39}$/.test(record.category))) typeError('Некорректная категория инструмента');
    if (record.turretSlot != null && (!Number.isInteger(record.turretSlot) || !positive(record.turretSlot))) typeError('Позиция револьвера должна быть положительным целым числом');
    if (record.favorite != null && typeof record.favorite !== 'boolean') typeError('Некорректная отметка избранного');
    if (record.checkedModeIds != null && (!Array.isArray(record.checkedModeIds) || record.checkedModeIds.length > 100 || !record.checkedModeIds.every(safeId))) typeError('Некорректные ссылки на проверенные режимы');

    for (const key of ['diameter','teeth','radius','noseRadius','vcMin','vcMax','feedMin','feedMax','apMin','apMax']) {
      if (record[key] != null && !positive(record[key], ['apMin','radius','noseRadius'].includes(key))) typeError(`Некорректное значение ${key}`);
    }
    if (record.teeth != null && !Number.isInteger(record.teeth)) typeError('Число зубьев должно быть целым');
    for (const key of ['vc','feed','ap']) if (record[key+'Min'] != null && record[key+'Max'] != null && record[key+'Min'] > record[key+'Max']) typeError('Перепутаны границы диапазона');
    if (record.ranges != null) {
      if (!isObject(record.ranges)) typeError('Некорректные диапазоны');
      for (const [group,ranges] of Object.entries(record.ranges)) {
        if (!/^[PMKNSH]$|^other$/.test(group) || !isObject(ranges)) typeError('Некорректная группа материала');
        for (const key of ['vc','feed','ap','depth','fn','fz','ae']) {
          const band = ranges[key];
          if (band == null) continue;
          if (!Array.isArray(band) || band.length !== 2 || !band.every(v=>positive(v,key==='ap'||key==='depth')) || band[0] > band[1]) typeError('Некорректный диапазон инструмента');
        }
      }
    }
  }
  if (store === 'profiles') {
    if (!requireName(record.name ?? record.label)) typeError('Укажите название станка');
    for (const key of ['mainRpm','liveRpm','liveHoldingRpm','holdingRpm','chuckRpm','userRpm','diameterMax']) {
      if (record[key] != null && !positive(record[key])) typeError(`Некорректный предел ${key}`);
    }
  }
  if (store === 'modes' || store === 'history') {
    if (store === 'modes' && !requireName(record.name ?? record.label)) typeError('Укажите название режима');
    if (!isObject(record.input)) typeError('Отсутствуют параметры расчёта');
    if (record.favorite != null && typeof record.favorite !== 'boolean') typeError('Некорректная отметка избранного');
    if (record.tags != null && (!Array.isArray(record.tags) || !record.tags.every(requireName))) typeError('Некорректные отметки результата');
  }
  if (store === 'photos') {
    const payload = typeof record.dataURL === 'string' && record.dataURL.match(photoURL)?.[1];
    if (!payload || payload.length % 4 || payload.length > Math.ceil(MAX_PHOTO_BYTES/3)*4) typeError('Неподдерживаемое фото или размер больше 3 МБ');
    if (record.name != null && !requireName(record.name)) typeError('Некорректное имя фотографии');
  }
  if (store === 'settings' && !Object.hasOwn(record,'value')) typeError('Отсутствует значение настройки');
  return record;
}
export function validateBackup(text) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT_CHARS) typeError('Размер резервной копии превышает 25 МБ');
  let payload;
  try { payload=JSON.parse(text); } catch { typeError('Некорректный JSON'); }
  if (!isObject(payload) || payload.format !== DB_NAME || payload.version !== SCHEMA_VERSION || !isObject(payload.data)) typeError('Формат или версия резервной копии не поддерживается');
  if (Object.keys(payload.data).some(key=>!STORES.includes(key))) typeError('Неизвестный раздел резервной копии');
  return Object.fromEntries(STORES.map(store=> {
    const entries = payload.data[store] ?? [];
    if (!Array.isArray(entries) || entries.length > MAX_RECORDS) typeError('Некорректный массив записей');
    const normalized = entries.map(value=>normalize(store,value,true));
    if (new Set(normalized.map(x=>x.id)).size !== normalized.length) typeError('Повторяющийся ID в резервной копии');
    return [store,normalized];
  }));
}
function request(req){ return new Promise((resolve,reject)=>{ req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error); }); }
function end(tx){ return new Promise((resolve,reject)=>{ tx.oncomplete=resolve; tx.onabort=()=>reject(tx.error || new Error('Транзакция отменена')); }); }
function pruneHistory(store) {
  // Count before opening the cursor so only the oldest entries are visited.
  const count = store.count();
  count.onsuccess=()=>{
    let surplus=count.result-HISTORY_LIMIT;
    if (surplus<=0) return;
    const scan=store.index('byCreatedAt').openCursor();
    scan.onsuccess=()=>{
      if (!scan.result || surplus--<=0) return;
      scan.result.delete();
      if(surplus>0) scan.result.continue();
    };
  };
}
export function openStorage({factory=globalThis.indexedDB,name=DB_NAME}={}) {
  if (!factory) return Promise.reject(new Error('IndexedDB недоступна. Изменения не будут сохранены.'));
  return new Promise((resolve,reject)=>{
    let blocked=false;
    const opening=factory.open(name,DB_VERSION);
    opening.onblocked=()=>{ blocked=true; reject(new Error('Закройте другие вкладки приложения и повторите.')); };
    opening.onupgradeneeded=event=>{
      const db=opening.result;
      if (event.oldVersion < 1) {
        for (const store of STORES) {
          const collection=db.createObjectStore(store,{keyPath:'id'});
          collection.createIndex('byCreatedAt','createdAt');
        }
      }
      if (event.oldVersion < 2) {
        opening.transaction.objectStore('tools').createIndex('byCategory','category');
      }
    };
    opening.onerror=()=>reject(opening.error);
    opening.onsuccess=()=>{
      const db=opening.result;
      if (blocked) return db.close();
      db.onversionchange=()=>db.close();
      async function execute(names,mode,fn) {
        const tx=db.transaction(names,mode);
        const complete=end(tx);
        try {
          const [result]=await Promise.all([fn(tx),complete]);
          return result;
        } catch(error) {
          try { tx.abort(); } catch {}
          await complete.catch(()=>{});
          throw error;
        }
      }
      resolve({
        list(store) {
          assertStore(store);
          return execute([store],'readonly',tx=>request(tx.objectStore(store).getAll()));
        },
        get(store,id) {
          assertStore(store);
          if (!safeId(id)) return Promise.reject(new TypeError('Недопустимый ID записи'));
          return execute([store],'readonly',tx=>request(tx.objectStore(store).get(id)));
        },
        async put(store,value) {
          const record=normalize(store,value);
          return execute([store],'readwrite',tx=>{
            const collection=tx.objectStore(store);
            // Keep the original creation timestamp when editing an existing entity.
            const previous=collection.get(record.id);
            return request(previous).then(old=>{
              if (old?.createdAt != null) record.createdAt=old.createdAt;
              const write=request(collection.put(record));
              if (store==='history') pruneHistory(collection);
              return write.then(()=>record);
            });
          });
        },
        async putWithPhotos(store,value,photos={}) {
          if (!['tools','modes'].includes(store) || !isObject(photos)) typeError('Фотографии можно привязать только к инструменту или режиму');
          const allowed=store==='tools'?['toolPhotoId','packagingPhotoId']:['photoId'];
          if (Object.keys(photos).some(k=>!allowed.includes(k))) typeError('Неизвестное поле фотографии');
          const entry={...value}, prepared=[];
          for (const [key,photo] of Object.entries(photos)) {
            if (photo===null) entry[key]=null;
            else {
              const checked=normalize('photos',{...photo,id:null});
              prepared.push(checked); entry[key]=checked.id;
            }
            if (key==='packagingPhotoId') entry.photoId=entry[key];
          }
          const record=normalize(store,entry);
          return execute([store,'photos'],'readwrite',tx=>{
            const target=tx.objectStore(store), album=tx.objectStore('photos');
            return request(target.get(record.id)).then(old=>{
              if (old?.createdAt != null) record.createdAt=old.createdAt;
              return Promise.all([...prepared.map(photo=>request(album.add(photo))),request(target.put(record))]).then(()=>record);
            });
          });
        },
        remove(store,id) {
          assertStore(store);
          if (!safeId(id)) return Promise.reject(new TypeError('Недопустимый ID записи'));
          return execute([store],'readwrite',tx=>request(tx.objectStore(store).delete(id)));
        },
        async exportJSON({toolsOnly=false}={}) {
          const names=toolsOnly?['tools','modes','photos']:STORES;
          const entries=await execute(names,'readonly',tx=>Promise.all(names.map(s=>request(tx.objectStore(s).getAll()))));
          const data=Object.fromEntries(names.map((s,i)=>[s,entries[i]]));
          if(toolsOnly){
            const modeIds=new Set(data.tools.flatMap(x=>x.checkedModeIds??[]));
            data.modes=data.modes.filter(x=>modeIds.has(x.id)&&x.tags?.includes('Проверен на станке'));
            const photoIds=new Set([...data.tools,...data.modes].flatMap(x=>[x.photoId,x.toolPhotoId,x.packagingPhotoId]).filter(Boolean));
            data.photos=data.photos.filter(x=>photoIds.has(x.id));
          }
          const backup=JSON.stringify({format:DB_NAME,version:SCHEMA_VERSION,scope:toolsOnly?'tools':'full',exportedAt:new Date().toISOString(),data});
          if (backup.length>MAX_IMPORT_CHARS) typeError('Слишком много данных для одной резервной копии. Удалите лишние фото после сохранения отдельно.');
          return backup;
        },
        async importJSON(text,{replace=false}={}) {
          const data=validateBackup(text);
          if (typeof replace!=='boolean') typeError('Неизвестный режим импорта');
          if (replace && JSON.parse(text).scope==='tools') typeError('Копия библиотеки не может заменять всю базу');
          return execute(STORES,'readwrite',tx=>Promise.all(STORES.map(store=>{
            const collection=tx.objectStore(store);
            if (replace) collection.clear();
            if (replace) {
              const jobs=data[store].map(record=>request(collection.put(record)));
              if (store==='history') pruneHistory(collection);
              return Promise.all(jobs).then(()=>({store,imported:jobs.length,skipped:0}));
            }
            // Default merge preserves every existing record on ID collision.
            return request(collection.getAllKeys()).then(keys=>{
              const occupied=new Set(keys),fresh=data[store].filter(record=>!occupied.has(record.id));
              const jobs=fresh.map(record=>request(collection.add(record)));
              if (store==='history') pruneHistory(collection);
              return Promise.all(jobs).then(()=>({store,imported:fresh.length,skipped:data[store].length-fresh.length}));
            });
          })));
        },
        close:()=>db.close()
      });
    };
  });
}
function asDataUrl(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(reader.error);
    reader.onload=()=>resolve(reader.result);
    reader.readAsDataURL(file);
  });
}
/** Decode locally, omit image metadata and resize phone photos before IndexedDB storage. */
export async function photoRecord(file) {
  if (!file || !/^image\/(?:png|jpeg|webp|avif|heic|heif)$/i.test(file.type) || !file.size || file.size>25*1024*1024) {
    throw new TypeError('Выберите фото PNG, JPEG, WebP, AVIF или HEIC до 25 МБ.');
  }
  const url=URL.createObjectURL(file);
  try {
    const image=await new Promise((resolve,reject)=>{
      const it=new Image();
      it.onload=()=>resolve(it);
      it.onerror=()=>reject(new Error('Не удалось открыть фото. Попробуйте JPEG или PNG.'));
      it.src=url;
    });
    const scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx) throw new Error('Подготовка фото недоступна в этом браузере.');
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    let encoded=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.85));
    if(encoded?.type!=='image/webp' || encoded.size>MAX_PHOTO_BYTES) encoded=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.8));
    if(!encoded || encoded.size>MAX_PHOTO_BYTES) throw new Error('Не удалось уменьшить фотографию до 3 МБ.');
    return {name:String(file.name || 'Фото').slice(0,400),dataURL:await asDataUrl(encoded)};
  } finally {URL.revokeObjectURL(url);}
}
