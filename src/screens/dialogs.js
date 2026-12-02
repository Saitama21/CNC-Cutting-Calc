import { holders, decodeHolder, checkHolderFit } from '../../data/holders.js';
import { photoRecord } from '../storage/index.js';
export function createScreens(ctx){
 const {el,dialog,number}=ctx;
 const shell=()=>el('div',null,{class:'dialog-stack'});
 function b(label,fn,attrs={}){
  const x=el('button',label,{type:'button',...attrs});
  x.onclick=()=>Promise.resolve().then(fn).catch(e=>error(x.parentElement,e));return x;
 }
 function error(container,e){let out=container?.querySelector(':scope > [role=alert]');if(!out&&container){out=el('p',null,{role:'alert'});container.append(out)}if(out)out.textContent=e?.message||String(e)}
 function field(form,name,label,value='',options={}){
  const row=el('label',label,{class:'dialog-label'});
  const x=options.choices?el('select',null,{name}):el('input',null,{name,type:options.type??'text',inputmode:options.inputmode??null,accept:options.accept??null,capture:options.capture??null});
  if(options.choices)for(const [id,text] of options.choices)x.append(el('option',text,{value:id}));
  if(options.type!=='file')x.value=value??'';
  if(options.required)x.required=true;
  row.append(x);form.append(row);return x;
 }
 function n(form,key){const raw=form.elements[key]?.value?.trim();if(!raw)return null;const out=number(raw);if(out===null)throw new Error('«'+form.elements[key].parentElement.firstChild.textContent+'»: введите число.');return out}
 async function readPhoto(file){
  if(!file)return null;
  const photo=await ctx.db.put('photos',await photoRecord(file));
  return photo?.id??null;
 }
 function formFor(title,handler,back){
  const f=el('form',null,{class:'dialog-stack'}),submit=el('button','Сохранить',{type:'submit'});
  f.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await handler(f)}catch(err){error(f,err)}finally{submit.disabled=false}};
  return {form:f,finish(){const actions=el('div',null,{class:'dialog-actions'});if(back)actions.append(b('Назад',back));actions.append(submit);f.append(actions);dialog(title,f)}};
 }
 async function showPhoto(container,photoId){
  if(!photoId)return;
  const p=await ctx.db.get('photos',photoId);if(p)container.append(el('img',null,{src:p.dataURL,alt:'Локальное фото',class:'saved-photo'}));
 }
 function modes(){
  const p=shell(), o=ctx.operations.find(x=>x.id===ctx.state.operation), css=o?.css===true, sync=['thread-external','thread-internal','tap'].includes(o?.id);
  const g=field(p,'spindle','Режим шпинделя',ctx.state.mode,{choices:css?[['G97','G97 · постоянные обороты'],['G96','G96 · постоянная скорость резания']]:[['G97','G97 · постоянные обороты']]});
  const f=field(p,'feedMode','Режим подачи',ctx.state.feedMode,{choices:sync?[['G95','G95 · синхронно по ходу']]:o?.id==='mill'?[['G94','G94 · мм/мин, расчёт из Fz']]:[['G95','G95 · мм/об'],['G94','G94 · мм/мин']]});
  const l=field(p,'limit','Предел G96, об/мин',ctx.state.rpmLimit,{inputmode:'numeric'});
  const label=l.parentElement;
  if(!o.fields.includes('length')&&!['facing','parting'].includes(o.id))field(p,'length','Длина рабочего прохода, мм (необязательно)',ctx.state.length,{inputmode:'decimal'});
  const update=()=>{label.hidden=g.value!=='G96';f.disabled=g.value==='G96'||sync||o?.id==='mill';if(g.value==='G96')f.value='G95'};
  g.onchange=update;update();
  p.append(el('p','Ограничение G96 обязательно. В Siemens обычный G96 выбирает подачу на оборот.'),b('Применить',()=>{
   const limit=number(l.value);
   if(g.value==='G96'&&(!Number.isInteger(limit)||limit<=0))throw new Error('Укажите положительное целое ограничение оборотов.');
   const previous=ctx.state.feedMode;
   if(previous!==f.value&&o?.id!=='mill'&&!sync){
    const last=ctx.result;
    ctx.state.feed=f.value==='G94'?(last?.ok?last.feedPerMinute:null):(last?.ok?last.feedPerRev:null);
   }
   const v=p.querySelector('[name=length]');if(v){const value=number(v.value);if(v.value.trim()&&!(value>0))throw new Error('Длина рабочего прохода должна быть положительной.');ctx.state.length=value;}
   ctx.state.feedMode=f.value;ctx.state.mode=g.value;ctx.state.rpmLimit=g.value==='G96'?limit:null;
   ctx.afterChange();document.getElementById('dialog').close();
  }));
  dialog('Шпиндель и подача',p);
 }
 const tags=['Проверен на станке','Хорошая чистота поверхности','Хорошее дробление стружки','Вибрация','Повышенный износ','Перегрев','Требуется корректировка'];
 async function saveMode(entry=null){
  const input=entry?.input??ctx.copyInput();
  const {form,finish}=formFor(entry?.id?'Редактировать режим':'Сохранить режим',async f=>{
   const photoId=f.elements.photo.files[0]?await readPhoto(f.elements.photo.files[0]):entry?.photoId??null;
   const labels=[...f.querySelectorAll('input[name=tag]:checked')].map(n=>n.value);
   await ctx.db.put('modes',{...(entry??{}),name:f.elements.title.value.trim(),input,favorite:f.elements.favorite.checked,tags:labels,photoId});
   await saved('modes');
  },()=>saved('modes'));
  field(form,'title','Название',entry?.name??ctx.tool().label+' · '+input.diameter+' мм',{required:true});
  const fav=field(form,'favorite','Избранное','',{type:'checkbox'});fav.checked=!!entry?.favorite;
  for(const tag of tags){const x=field(form,'tag',tag,tag,{type:'checkbox'});x.checked=!!entry?.tags?.includes(tag)}
  field(form,'photo','Фото результата','',{type:'file',accept:'image/*'});
  await showPhoto(form,entry?.photoId);finish();
 }
 async function saved(section='modes'){
  if(!ctx.db)throw new Error('Хранилище пока недоступно.');
  const p=shell(),nav=el('div',null,{class:'dialog-actions'});
  nav.append(b('Сохранённые',()=>saved('modes'),{'aria-pressed':String(section==='modes')}),b('Избранное',()=>saved('favorite'),{'aria-pressed':String(section==='favorite')}),b('История',()=>saved('history'),{'aria-pressed':String(section==='history')}));
  p.append(nav,b('Сохранить текущий расчёт',()=>saveMode(),{disabled:ctx.result?.ok?null:true}));
  const q=field(p,'search','Поиск');q.type='search';const list=el('div',null,{class:'dialog-stack'});p.append(list);
  const entries=(await ctx.db.list(section==='history'?'history':'modes')).filter(x=>section!=='favorite'||x.favorite).sort((a,b)=>b.updatedAt-a.updatedAt);
  function draw(){
   const needle=q.value.trim().toLocaleLowerCase('ru');
   list.replaceChildren();const hits=entries.filter(x=>[x.name,x.label,...(x.tags??[])].some(x=>String(x??'').toLocaleLowerCase('ru').includes(needle)));
   if(!hits.length)list.append(el('p','Записей нет.'));
   for(const x of hits){
    const card=el('article',null,{class:'saved-entry'}), actions=el('div',null,{class:'dialog-actions'});
    card.append(el('strong',x.name??x.label),el('small',new Date(x.updatedAt).toLocaleString('ru')),actions);
    if(x.tags?.length)card.append(el('p',x.tags.join(' · ')));
    actions.append(b('Открыть',()=>{ctx.restore(x.input);document.getElementById('dialog').close()}));
    if(section==='history')actions.append(b('Сохранить',()=>saveMode({input:x.input,name:x.label})));
    else actions.append(b(x.favorite?'Убрать ★':'В избранное',async()=>{await ctx.db.put('modes',{...x,favorite:!x.favorite});await saved(section)}), b('Правка',()=>saveMode(x)),b('Дублировать',async()=>{const {id,...copy}=x;await ctx.db.put('modes',{...copy,name:x.name+' (копия)'});await saved(section)}));
    actions.append(b('Удалить',async()=>{if(confirm('Удалить только эту запись?')){await ctx.db.remove(section==='history'?'history':'modes',x.id);await saved(section)}}));
    list.append(card);
   }
  }
  q.oninput=draw;draw();dialog('Режимы и история',p);
 }
 async function settings(){
  if(!ctx.db)throw new Error('Хранилище пока недоступно.');
  const p=shell(), selector=field(p,'profile','Профиль станка',ctx.state.profile.id,{choices:[ctx.defaultProfile,...ctx.profiles.filter(x=>x.id!==ctx.defaultProfile.id)].map(x=>[x.id,x.label])});
  selector.onchange=()=>{ctx.state.profile=ctx.profiles.find(x=>x.id===selector.value)??{...ctx.defaultProfile};ctx.afterChange();void settings()};
  p.append(el('p',(ctx.state.profile.controller||'Стойка не указана')+' · '+(ctx.state.profile.wcs||'G54')),b('Добавить профиль',()=>profileForm()),b('Задать ограничения профиля',()=>profileForm(ctx.state.profile)),b('Справочник инструментов',catalog),b('База державок',holderCatalog),b('Добавить инструмент',()=>toolForm()),b('С коробочки',ocr),b('Экспорт JSON',async()=>{
   const text=await ctx.db.exportJSON();const blob=new Blob([typeof text==='string'?text:JSON.stringify(text)],{type:'application/json'});
   const u=URL.createObjectURL(blob), a=el('a',null,{href:u,download:'cnc-cutting-calc-backup.json'});a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)
  }));
  const upload=field(p,'backup','Импорт JSON (добавить новые записи)','',{type:'file',accept:'.json,application/json'});
  upload.onchange=async()=>{try{const file=upload.files[0];if(!file)return;if(file.size>25*1024*1024)throw new Error('Файл больше 25 МБ.');await ctx.db.importJSON(await file.text());await ctx.sync();error(p,'Резервная копия импортирована.');}catch(e){error(p,e)}};
  p.append(el('p','Данные и фотографии остаются в браузере. Сделайте резервную копию перед очисткой данных сайта.'));
  dialog('Настройки',p);
 }
 function profileForm(p){
  const {form,finish}=formFor(p?'Ограничения станка':'Новый профиль',async f=>{
   const rec={...p,label:f.elements.label.value.trim(),controller:f.elements.controller.value.trim(),wcs:'G54',yAxis:f.elements.yAxis.checked,liveTool:f.elements.liveTool.checked,turret:n(f,'turret')};
   for(const k of ['mainRpm','liveRpm','holdingRpm','chuckRpm','userRpm','diameterMax'])rec[k]=n(f,k);
   if(!p?.id)rec.id=crypto.randomUUID();
   await ctx.db.put('profiles',rec);await ctx.sync();ctx.state.profile=rec;ctx.afterChange();await settings();
  },settings);
  field(form,'label','Название',p?.label,{required:true});field(form,'controller','Стойка',p?.controller);
  for(const [k,v] of Object.entries({mainRpm:'Основной шпиндель, об/мин',liveRpm:'Приводной инструмент, об/мин',holdingRpm:'Закрепление, об/мин',chuckRpm:'Патрон, об/мин',userRpm:'Пользовательский предел, об/мин',diameterMax:'Подтверждённый предел диаметра, мм',turret:'Позиций револьвера'}))field(form,k,v,p?.[k],{inputmode:'decimal'});
  field(form,'yAxis','Ось Y','',{type:'checkbox'}).checked=!!p?.yAxis;
  field(form,'liveTool','Приводной инструмент','',{type:'checkbox'}).checked=!!p?.liveTool;
  form.append(el('p','Неизвестные пределы оставьте пустыми. App не считает неизвестный предел безопасным.'));finish();
 }
 async function catalog(){
  const p=shell(), query=field(p,'filter','Фильтр инструментов');query.type='search';
  const {tools,families}=await import('../../data/catalog.js');const personal=await ctx.db.list('tools'),all=[...personal,...tools];
  const results=el('div',null,{class:'dialog-stack'});p.append(b('Назад',settings),b('Добавить инструмент',()=>toolForm()),results);
  function render(){const q=query.value.trim().toLowerCase();const hits=all.filter(t=>[t.label,t.grade,t.manufacturer,t.type].some(v=>String(v??'').toLowerCase().includes(q)));results.replaceChildren(el('p','Найдено: '+hits.length+' из '+all.length+' (показано до 30).'));
   for(const t of hits.slice(0,30))results.append(b(t.label+' · '+(t.grade||t.type),()=>toolDetails(t,personal.some(x=>x.id===t.id))));
   if(families?.length&&!q)results.append(el('p','Семейства: '+families.map(x=>typeof x==='string'?x:x.label).join(', ')));
  }
  query.oninput=render;render();dialog('Инструменты',p);
 }
 function holderCatalog(){
  const p=shell(), q=field(p,'holder-query','Поиск по маркировке, посадке или станку');
  q.type='search';const hits=shell();p.append(hits,b('Назад',settings));
  const draw=()=>{const text=q.value.toLowerCase().replace(/\s/g,'');const list=holders.filter(h=>[h.label,h.machine,h.stamp].some(x=>x.toLowerCase().replace(/\s/g,'').includes(text)));
   hits.replaceChildren(...list.map(h=>b(h.label+' · '+h.machine,()=>holderDetails(h,holderCatalog))));
   if(!list.length)hits.append(el('p','Нет подтверждённых записей.'));
  };q.oninput=draw;draw();dialog('База державок',p);
 }
 async function holderDetails(h,back,selected=null){
  const p=shell();
  p.append(el('p',h.machine+' · '+h.application),el('p','Маркировка посадки на фото: '+h.stamp+'. Фото показывает установку державки, не проверку посадки конкретной пластины или станочных зазоров.'),
   el('img',null,{src:new URL('../../'+h.image,import.meta.url).href,alt:'Фото державки MTJNR2525M16 на станке, маркировка TN 1604',class:'saved-photo'}));
  const rows=el('dl');
  for(const [name,detail] of decodeHolder(h.label)??[]){rows.append(el('dt',name),el('dd',detail))}
  p.append(el('h3','ISO-маркировка и номинальная геометрия'),rows,el('p','Производитель, точные размеры установленного экземпляра, вылет и момент затяжки не подтверждены.'));
  const q=field(p,'insert-fit','Проверить маркировку пластины',selected?.designation??'TNMG160404-GF');
  const answer=el('p',null,{'aria-live':'polite'});
  const update=()=>{answer.textContent=checkHolderFit(h,q.value).text;};
  q.oninput=update;update();p.append(answer);
  const {tools}=await import('../../data/catalog.js');
  for(const item of tools.filter(t=>h.linkedToolIds.includes(t.id)))p.append(b('Открыть '+item.label,()=>toolDetails(item,false)));
  const sources=el('details');sources.append(el('summary','Источники и варианты посадки'));
  for(const x of h.sources){const row=el('p');row.append(el('a',x.label,{href:x.url,target:'_blank',rel:'noopener noreferrer'}));sources.append(row)}
  p.append(sources,b('Назад',back));dialog(h.label,p);
 }
 async function toolDetails(t,isUser){
  const p=shell();p.append(el('p',[t.manufacturer,t.grade,t.holder].filter(Boolean).join(' · ')));
  const info=t.status==='package-verified'?'Диапазоны сверены с этикеткой пользователя.':(Object.keys(t.ranges??{}).length?'Подтверждены только указанные диапазоны.':'Маркировка и сплав подтверждены, режимы не подтверждены.');
  p.append(el('p',t.sourceNote??info));
  for(const [g,r] of Object.entries(t.ranges??{}))p.append(el('p',g+': '+Object.entries(r).map(([k,v])=>k+' '+v.join('–')).join(' · ')));
  if(t.source&&/^https:\/\//.test(t.source))p.append(el('a','Источник производителя',{href:t.source,target:'_blank',rel:'noopener noreferrer'}));
  if(t.image&&/^public\/assets\/[a-z0-9-]+\.webp$/.test(t.image))p.append(el('img',null,{src:new URL('../../'+t.image,import.meta.url).href,alt:'Этикетка с маркировкой и диапазонами TNMG160404-GF PT8020A',class:'saved-photo'}));
  if(t.notes)p.append(el('p',t.notes));
  const holder=holders.find(h=>h.id===t.holderId);if(holder)p.append(b('Державка '+holder.label,()=>holderDetails(holder,()=>toolDetails(t,isUser),t)));
  await showPhoto(p,t.photoId);
  p.append(b('Выбрать в калькуляторе',()=>{ctx.chooseTool(t.id);document.getElementById('dialog').close()}));
  if(isUser)p.append(b('Редактировать',()=>toolForm(t)));
  p.append(b('Назад',catalog));dialog(t.label,p);
 }
 function toolForm(initial={},attached=null){
  const {form,finish}=formFor(initial.id?'Редактировать инструмент':'Новый инструмент',async f=>{
   const group=f.elements.group.value, photo=f.elements.photo.files[0]??attached;
   const rec={...initial,id:initial.id??crypto.randomUUID(),label:f.elements.label.value.trim(),grade:f.elements.grade.value.trim(),manufacturer:f.elements.manufacturer.value.trim(),type:f.elements.kind.value,status:'user-entered',ranges:{...(initial.ranges??{})},materialLabel:f.elements.materialLabel.value.trim(),notes:f.elements.notes.value.trim()};
   for(const k of ['diameter','teeth','noseRadius'])rec[k]=n(f,k);
   const vals={};for(const [key,k] of [['vc','vc'],['feed','feed'],['depth','ap']]){
    const min=n(f,k+'Min'),max=n(f,k+'Max');
    if(min===null&&max===null)continue;
    if(min===null||max===null||min>max||min<0||(key!=='depth'&&min===0))throw new Error('Проверьте обе границы: '+k);
    vals[key]=[min,max];
   }
   rec.ranges[group]=vals;
   rec.photoId=photo?await readPhoto(photo):initial.photoId??null;
   await ctx.db.put('tools',rec);await ctx.sync();ctx.chooseTool(rec.id);document.getElementById('dialog').close();
  },catalog);
  field(form,'label','Маркировка',initial.label,{required:true});field(form,'manufacturer','Производитель',initial.manufacturer);field(form,'grade','Сплав',initial.grade);
  field(form,'kind','Тип инструмента',initial.type??ctx.category(),{choices:[['turning','Точение'],['grooving','Канавки / отрезание'],['drilling','Сверление'],['milling','Фрезерование'],['threading','Резьба']]});
  const group=field(form,'group','Группа ISO',Object.keys(initial.ranges??{})[0]??'M',{choices:['P','M','K','N','S','H','other'].map(x=>[x,x==='other'?'Вне ISO':x])});
  field(form,'materialLabel','Материал обработки',initial.materialLabel);
  for(const [k,label] of [['vc','Vc, м/мин'],['feed','Fn / Fz по типу инструмента'],['ap','Ap, мм']])for(const suffix of ['Min','Max'])field(form,k+suffix,label+' · '+suffix,'',{inputmode:'decimal'});
  function fill(){const r=initial.ranges?.[group.value];for(const [key,k] of [['vc','vc'],['feed','feed'],['depth','ap']]){form.elements[k+'Min'].value=r?.[key]?.[0]??'';form.elements[k+'Max'].value=r?.[key]?.[1]??''}}
  group.onchange=fill;fill();
  for(const [k,l] of [['diameter','Диаметр инструмента, мм'],['teeth','Зубья'],['noseRadius','Радиус вершины, мм']])field(form,k,l,initial[k],{inputmode:'decimal'});
  field(form,'notes','Примечание',initial.notes);field(form,'photo','Фото этикетки (файл)','',{type:'file',accept:'image/*'});
  form.append(el('p','Пользовательский диапазон не является подтверждением производителя или испытанием на станке.'));finish();
 }
 function ocr(){
  const p=shell(), status=el('p','Фото обрабатывается локально и никуда не отправляется.',{role:'status'});
  const cam=field(p,'camera','Снять камерой','',{type:'file',accept:'image/*',capture:'environment'});
  const pick=field(p,'gallery','Выбрать из галереи','',{type:'file',accept:'image/*'});
  const text=el('textarea',null,{rows:5,placeholder:'Маркировка и диапазоны для проверки'});const notes=el('div',null,{class:'dialog-stack'});
  let attached=null, parsed=null;
  const progress=e=>{const percent=Number(e?.progress??e);status.textContent=Number.isFinite(percent)?'OCR: '+Math.round(percent*(percent<=1?100:1))+'%':'Подготовка локального OCR…'};
  function check(r){parsed=r;notes.replaceChildren(el('p','Проверьте распознанные поля. Ничего не сохранено.'));
   for(const w of r.warnings??[])notes.append(el('small',String(w)));
   if(r.candidates?.length)notes.append(el('pre',JSON.stringify(r.candidates,null,2)));
  }
  const detect=async file=>{
    if(!file)return;attached=file;status.textContent='Распознавание…';
    try{const r=await ctx.recognizeLabel(file,{onProgress:progress});text.value=r.text??'';check(r);status.textContent='Проверьте распознанное по упаковке.'}
    catch(e){status.textContent=(e.message??'OCR недоступен')+' Доступен ручной ввод.'}
  };
  cam.onchange=()=>void detect(cam.files[0]);pick.onchange=()=>void detect(pick.files[0]);
  p.append(status,b('Подготовить OCR офлайн',async()=>{await ctx.prepareOfflineOCR({onProgress:progress});status.textContent='Локальные языковые данные загружены.'}),text,b('Разобрать текст',()=>check(ctx.parseLabel(text.value))),notes,b('Проверить поля вручную',()=>{
   const r=text.value.trim()?ctx.parseLabel(text.value):parsed; const vals=r?.values??{};
   const ranges={};
   for(const group of (r?.groups??[]).filter(x=>['P','M','K','N','S','H'].includes(x))){
    const rows=r.candidates.filter(x=>x.field==='vc'&&x.groups.includes(group));
    const vc=rows.length===1?[rows[0].min,rows[0].max]:null;
    if(vc)ranges[group]=Object.fromEntries([['vc',vc],['feed',vals.fn??vals.fz],['depth',vals.ap]].filter(([,v])=>Array.isArray(v)));
   }
   toolForm({label:r?.marking??'',grade:r?.grade??'',ranges},attached)
  }),b('Назад',settings));
  dialog('С коробочки',p);
 }
 return {modes,saved,settings};
}
