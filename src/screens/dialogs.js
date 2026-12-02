import { holderCatalog as holders, decodeHolder, checkHolderFit } from '../../data/holders.js';
import { reviseSavedMode } from './library.js';
import { offlineReadiness } from '../offline.js';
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
 function n(form,key){const input=form.elements?.[key]??form.querySelector('[name='+key+']');const raw=input?.value?.trim();if(!raw)return null;const out=number(raw);if(out===null)throw new Error('«'+input.parentElement.firstChild.textContent+'»: введите число.');return out}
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
  const rpm=field(p,'rpmInput','Заданные S для G97, об/мин (необязательно)',ctx.state.rpmInput,{inputmode:'decimal'});
  const end=['turning','boring'].includes(o.family)?field(p,'endDiameter','Конечный диаметр, мм (необязательно, пересчитывает Ap)',ctx.state.endDiameter,{inputmode:'decimal'}):null;
  const endError=end?el('small','',{class:'field-error',role:'alert',id:'mode-end-diameter-error',hidden:''}):null;
  if(end){end.setAttribute('aria-describedby',endError.id);end.parentElement.append(endError);end.oninput=()=>{endError.hidden=true;endError.textContent='';end.removeAttribute('aria-invalid')};}
  if(!o.fields.includes('length')&&!['facing','parting'].includes(o.id))field(p,'length','Длина рабочего прохода, мм (необязательно)',ctx.state.length,{inputmode:'decimal'});
  const update=()=>{label.hidden=g.value!=='G96';rpm.parentElement.hidden=g.value!=='G97';f.disabled=g.value==='G96'||sync||o?.id==='mill';if(g.value==='G96')f.value='G95'};
  g.onchange=update;update();
  p.append(el('p','Ограничение G96 обязательно. В Siemens обычный G96 выбирает подачу на оборот.'),b('Применить',()=>{
   const limit=number(l.value);
   if(g.value==='G96'&&(!Number.isInteger(limit)||limit<=0))throw new Error('Укажите положительное целое ограничение оборотов.');
   if(end){
    const message=ctx.validateEndDiameter(end.value);
    if(message){endError.hidden=false;endError.textContent=message;end.setAttribute('aria-invalid','true');end.focus();return;}
   }
   const v=p.querySelector('[name=length]'), length=v?number(v.value):ctx.state.length;
   if(v?.value.trim()&&!(length>0))throw new Error('Длина рабочего прохода должна быть положительной.');
   const direct=g.value==='G97'?n(p,'rpmInput'):null;if(direct!==null&&!(direct>=1))throw new Error('Обороты S должны быть не меньше 1 об/мин.');
   const feed=ctx.state.feedMode!==f.value&&o?.id!=='mill'&&!sync?
    (ctx.result?.ok?(f.value==='G94'?ctx.result.feedPerMinute:ctx.result.feedPerRev):null):ctx.state.feed;
   Object.assign(ctx.state,{feed,length,endDiameter:end?number(end.value):ctx.state.endDiameter,rpmInput:direct,
    feedMode:f.value,mode:g.value,rpmLimit:g.value==='G96'?limit:null});
   ctx.afterChange();document.getElementById('dialog').close();
  }));
  dialog('Шпиндель и подача',p);
 }
 const tags=['Проверен на станке','Хорошая чистота поверхности','Хорошее дробление стружки','Вибрация','Повышенный износ','Перегрев','Требуется корректировка'];
 async function saveMode(entry=null){
  const input=entry?.input??ctx.copyInput();
  const {form,finish}=formFor(entry?.id?'Редактировать режим':'Сохранить режим',async f=>{
   const newPhoto=f.elements.photo.files[0]?await photoRecord(f.elements.photo.files[0]):null;
   const replace=f.elements.replaceInput?.checked===true;
   if(replace&&!ctx.result?.ok)throw new Error('Текущий расчёт содержит ошибки.');
   const labels=replace?[]:[...f.querySelectorAll('input[name=tag]:checked')].map(n=>n.value);
   const name=f.elements.title.value.trim();if(!name)throw new Error('Введите название режима.');
   const revised=reviseSavedMode(entry??{input},{name,input:replace?ctx.copyInput():input,favorite:f.elements.favorite.checked,resultNotes:replace?'':f.elements.notes.value.trim()});
   if(replace){revised.tags=[];revised.photoId=null;revised.resultNotes='';delete revised.notes;}
   else{revised.tags=labels;revised.notes=revised.resultNotes;}
   await ctx.db.putWithPhotos('modes',revised,!replace&&newPhoto?{photoId:newPhoto}:{});
   await saved('modes');
  },()=>saved('modes'));
  field(form,'title','Название',entry?.name??ctx.tool().label+' · '+input.diameter+' мм',{required:true});
  const fav=field(form,'favorite','Избранное','',{type:'checkbox'});fav.checked=!!entry?.favorite;
  for(const tag of tags){const x=field(form,'tag',tag,tag,{type:'checkbox'});x.checked=!!entry?.tags?.includes(tag)}
  field(form,'notes','Что получилось',entry?.resultNotes??entry?.notes);
  field(form,'photo','Фото результата','',{type:'file',accept:'image/*'});
  if(entry?.id)field(form,'replaceInput','Заменить параметры текущим расчётом (снять отметки и фото прежней обработки)','',{type:'checkbox'});
  await showPhoto(form,entry?.photoId);finish();
 }
 async function saved(section='modes'){
  if(!ctx.db)throw new Error('Хранилище пока недоступно.');
  const p=shell(),nav=el('div',null,{class:'dialog-actions'});
  nav.append(b('Сохранённые',()=>saved('modes'),{'aria-pressed':String(section==='modes')}),b('Избранное',()=>saved('favorite'),{'aria-pressed':String(section==='favorite')}),b('История',()=>saved('history'),{'aria-pressed':String(section==='history')}));
  p.append(nav,b('Сохранить текущий расчёт',()=>saveMode(),{disabled:ctx.result?.ok?null:true}));
  const q=field(p,'search','Поиск');q.type='search';const list=el('div',null,{class:'dialog-stack'});p.append(list);
  const entries=(await ctx.db.list(section==='history'?'history':'modes')).filter(x=>section!=='favorite'||x.favorite).sort((a,b)=>b.updatedAt-a.updatedAt);
  function awaitPhotoIfOpen(card,x){if(x.photoId){const photo=el('details');const heading=el('summary','Фото обработки');photo.append(heading);card.append(photo);photo.ontoggle=()=>{if(photo.open&&photo.childElementCount===1)void showPhoto(photo,x.photoId).catch(e=>error(photo,e));};}}
  function draw(){
   const needle=q.value.trim().toLocaleLowerCase('ru');
   list.replaceChildren();const hits=entries.filter(x=>[x.name,x.label,x.notes,...(x.tags??[])].some(x=>String(x??'').toLocaleLowerCase('ru').includes(needle)));
   if(!hits.length)list.append(el('p','Записей нет.'));
   for(const x of hits){
    const card=el('article',null,{class:'saved-entry'}), actions=el('div',null,{class:'dialog-actions'});
    card.append(el('strong',x.name??x.label),el('small',new Date(x.updatedAt).toLocaleString('ru')),actions);
    if(x.tags?.length)card.append(el('p',x.tags.join(' · ')));if(x.resultNotes??x.notes)card.append(el('p',x.resultNotes??x.notes));awaitPhotoIfOpen(card,x);
    actions.append(b('Открыть',()=>{ctx.restore(x.input);document.getElementById('dialog').close()}));
    if(section==='history')actions.append(b('Сохранить',()=>saveMode({input:x.input,name:x.label})));
    else actions.append(b(x.favorite?'Убрать ★':'В избранное',async()=>{await ctx.db.put('modes',{...x,favorite:!x.favorite});await saved(section)}), b('Правка',()=>saveMode(x)),b('Дублировать',async()=>{const {id,...copy}=x;await ctx.db.put('modes',{...copy,name:x.name+' (копия)'});await saved(section)}));
    actions.append(b('Удалить',async()=>{if(confirm('Удалить только эту запись?')){await ctx.db.remove(section==='history'?'history':'modes',x.id);await saved(section)}}));
    list.append(card);
   }
  }
  q.oninput=draw;draw();dialog('Режимы и история',p);
 }
 function offlinePanel({canPrepare=false}={}){
  const section=el('section',null,{class:'settings-group','aria-label':'Автономный режим'});
  const summary=el('p','Проверяю автономный режим…',{'role':'status'});
  const tip=el('small','',{'data-cache-tip':''}), actions=el('div',null,{class:'offline-actions'});
  const labels={ready:'готово без сети',missing:'не все файлы сохранены',pending:'ещё не активировано',
   unavailable:'браузер не поддерживает',unknown:'пока не подтверждено'};
  let loading=false, attempt=0;
  async function read(){
   const request=++attempt;summary.textContent='Проверяю автономный режим…';
   try{
    const s=await offlineReadiness();
    if(request!==attempt)return;
    summary.textContent='Калькулятор: '+labels[s.core]+'. OCR: '+(s.ocr==='missing'?
     `пакет не загружен полностью (${s.ocrCached} из ${s.ocrTotal}).`:labels[s.ocr]+'.');
    tip.textContent=s.ocr==='missing'?'Подключитесь к интернету, чтобы загрузить недостающие файлы OCR.':
     s.core!=='ready'?'Откройте приложение с интернетом и дождитесь загрузки.':'';
   }catch{if(request===attempt)summary.textContent='Не удалось проверить автономную готовность.'}
  }
  const verify=b('Проверить офлайн-готовность',read);
  actions.append(verify);
  const prepare=canPrepare?b('Подготовить OCR офлайн',async()=>{
   if(loading)return;loading=true;++attempt;prepare.disabled=verify.disabled=true;
   try{await ctx.prepareOfflineOCR({onProgress:e=>{summary.textContent='Загрузка OCR: '+Math.round(e.progress*100)+'%.';}});await read();}
   catch{await read();tip.textContent='Не удалось дозагрузить OCR. Проверьте соединение и повторите попытку.';}
   finally{prepare.disabled=verify.disabled=false;loading=false;}
  }):null;
  if(prepare)actions.append(prepare);
  section.append(el('h3','Автономный режим'),summary,tip,actions);
  void read();return section;
 }
 async function settings(){
  if(!ctx.db)throw new Error('Хранилище пока недоступно.');
  const p=el('div',null,{class:'settings-panel'}), group=title=>{
   const card=el('section',null,{class:'settings-group','aria-label':title});card.append(el('h3',title));return card;
  };
  const machine=group('Станок'), inventory=group('Инструменты и распознавание'), backup=group('Резервная копия');
  const selector=field(machine,'profile','Профиль станка',ctx.state.profile.id,{choices:[ctx.profiles.find(x=>x.id===ctx.defaultProfile.id)??ctx.defaultProfile,...ctx.profiles.filter(x=>x.id!==ctx.defaultProfile.id)].map(x=>[x.id,x.label])});
  selector.onchange=()=>{ctx.state.profile=ctx.profiles.find(x=>x.id===selector.value)??{...ctx.defaultProfile};ctx.afterChange();void settings()};
  machine.append(el('p',(ctx.state.profile.controller||'Стойка не указана')+' · '+(ctx.state.profile.wcs||'G54')),
   b('Добавить профиль',()=>profileForm()),b('Задать ограничения профиля',()=>profileForm(ctx.state.profile)));
  inventory.append(b('Справочник инструментов',catalog),b('База державок',holderCatalog),b('Мой инструмент',()=>ctx.showPersonal(settings)),b('С коробочки',ocr));
  backup.append(b('Экспорт JSON',async()=>{
   const text=await ctx.db.exportJSON(), blob=new Blob([text],{type:'application/json'});
   const u=URL.createObjectURL(blob), a=el('a',null,{href:u,download:'cnc-cutting-calc-backup.json'});a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)
  }));
  const upload=field(backup,'backup','Импорт JSON (добавить новые записи)','',{type:'file',accept:'.json,application/json'});
  upload.onchange=async()=>{try{const file=upload.files[0];if(!file)return;if(file.size>25*1024*1024)throw new Error('Файл больше 25 МБ.');await ctx.db.importJSON(await file.text());await ctx.sync();error(backup,'Резервная копия импортирована.');}catch(e){error(backup,e)}};
  backup.append(el('p','Данные и фотографии остаются в браузере. Сделайте резервную копию перед очисткой данных сайта.'));
  p.append(machine,offlinePanel({canPrepare:true}),inventory,backup);dialog('Настройки',p);
 }
 function profileForm(p){
  const {form,finish}=formFor(p?'Ограничения станка':'Новый профиль',async f=>{
   const rec={...p,label:f.elements.label.value.trim(),controller:f.elements.controller.value.trim(),wcs:'G54',yAxis:f.elements.yAxis.checked,liveTool:f.elements.liveTool.checked,turret:n(f,'turret')};
   for(const k of ['mainRpm','liveRpm','liveHoldingRpm','holdingRpm','chuckRpm','userRpm','diameterMax'])rec[k]=n(f,k);
   for(const k of ['mainRpm','liveRpm','liveHoldingRpm','holdingRpm','chuckRpm','userRpm','diameterMax'])if(rec[k]!==null&&!(rec[k]>0))throw new Error('Пределы должны быть положительными.');
   if(rec.turret!==null&&(!Number.isInteger(rec.turret)||rec.turret<=0))throw new Error('Число позиций должно быть положительным целым.');
   if(rec.id===ctx.defaultProfile.id&&rec.mainRpm>ctx.defaultProfile.mainRpm)throw new Error('Основной шпиндель CK52PT-Y: не более 4000 об/мин.');
   if(!p?.id)rec.id=crypto.randomUUID();
   await ctx.db.put('profiles',rec);await ctx.sync();ctx.state.profile=rec;ctx.afterChange();await settings();
  },settings);
  field(form,'label','Название',p?.label,{required:true});field(form,'controller','Стойка',p?.controller);
  for(const [k,v] of Object.entries({mainRpm:'Основной шпиндель, об/мин',liveRpm:'Приводной инструмент, об/мин',liveHoldingRpm:'Крепление приводного инструмента, об/мин',holdingRpm:'Закрепление, об/мин',chuckRpm:'Патрон, об/мин',userRpm:'Пользовательский предел, об/мин',diameterMax:'Подтверждённый предел диаметра, мм',turret:'Позиций револьвера'}))field(form,k,v,p?.[k],{inputmode:'decimal'});
  field(form,'yAxis','Ось Y','',{type:'checkbox'}).checked=!!p?.yAxis;
  field(form,'liveTool','Приводной инструмент','',{type:'checkbox'}).checked=!!p?.liveTool;
  form.append(el('p','Неизвестные пределы оставьте пустыми. App не считает неизвестный предел безопасным.'));finish();
 }
 function catalog(){return ctx.showPicker({mode:'catalog',back:settings})}
 function holderCatalog(){
  const p=shell(), q=field(p,'holder-query','Поиск по маркировке, посадке или станку');
  q.type='search';const hits=shell();p.append(hits,b('Назад',settings));
  const draw=()=>{const text=q.value.toLowerCase().replace(/\s/g,'');const list=holders.filter(h=>[h.label,h.machine,h.manufacturer,h.stamp].some(x=>String(x??'').toLowerCase().replace(/\s/g,'').includes(text)));
   hits.replaceChildren(...list.map(h=>b(h.label+' · '+(h.machine??h.manufacturer??''),()=>holderDetails(h,holderCatalog))));
   if(!list.length)hits.append(el('p','Нет подтверждённых записей.'));
  };q.oninput=draw;draw();dialog('База державок',p);
 }
 async function holderDetails(h,back,selected=null){
  const p=shell();
  p.append(el('p',[h.machine,h.manufacturer,h.application].filter(Boolean).join(' · ')),
   el('p',(h.image?'Посадка по фото: ':'Посадка в каталоге: ')+h.stamp),
   el('p',h.image?'Установка показана на фото, но посадка конкретной пластины и зазоры не проверены.':'Номинальная геометрия из каталога производителя. Установка на CK52PT-Y не подтверждена.'));
  if(h.image)p.append(el('img',null,{src:new URL('../../'+h.image,import.meta.url).href,alt:'Маркировка державки и её посадки',class:'saved-photo'}));
  if(h.clamping)p.append(el('p','Крепление: '+h.clamping));
  const rows=el('dl');
  for(const [name,detail] of decodeHolder(h.label)??[]){rows.append(el('dt',name),el('dd',detail))}
  p.append(el('h3','ISO-маркировка и номинальная геометрия'),rows,el('p','Производитель, точные размеры установленного экземпляра, вылет и момент затяжки не подтверждены.'));
  const q=field(p,'insert-fit','Проверить маркировку пластины',selected?.designation??(h.image?'TNMG160404-GF':''));
  const answer=el('p',null,{'aria-live':'polite'});
  const update=()=>{answer.textContent=checkHolderFit(h,q.value).text;};
  q.oninput=update;update();p.append(answer);
  const {tools}=await import('../../data/catalog.js');
  for(const item of tools.filter(t=>h.linkedToolIds.includes(t.id)))p.append(b('Открыть '+item.label,()=>toolDetails(item,false)));
  const sources=el('details');sources.append(el('summary','Источники и варианты посадки'));
  for(const x of h.sources){const row=el('p');row.append(el('a',x.label,{href:x.url,target:'_blank',rel:'noopener noreferrer'}));sources.append(row)}
  p.append(sources,b('Назад',back));dialog(h.label,p);
 }
 async function toolDetails(t,isUser,back=catalog){
  const p=shell();p.append(el('p',[t.manufacturer,t.grade,t.holder].filter(Boolean).join(' · ')));
  const info=isUser?'Пользовательская запись. Точность данных проверяет владелец.':t.status==='package-verified'?'Диапазоны сверены с этикеткой пользователя.':(t.manufacturerRanges?.length?'Диапазоны изготовителя подтверждены только для указанных условий.':Object.keys(t.ranges??{}).length?'Подтверждены только указанные диапазоны.':'Маркировка и сплав подтверждены, режимы не подтверждены.');
  p.append(el('p',t.sourceNote??info));
  for(const [g,r] of Object.entries(t.ranges??{}))p.append(el('p',g+': '+Object.entries(r).map(([k,v])=>k+' '+v.join('–')).join(' · ')));
  if(t.source&&/^https:\/\//.test(t.source))p.append(el('a','Источник производителя',{href:t.source,target:'_blank',rel:'noopener noreferrer'}));
  if(t.image&&/^public\/assets\/[a-z0-9-]+\.webp$/.test(t.image))p.append(el('img',null,{src:new URL('../../'+t.image,import.meta.url).href,alt:'Этикетка с маркировкой и диапазонами TNMG160404-GF PT8020A',class:'saved-photo'}));
  if(t.notes)p.append(el('p',t.notes));
  if(!isUser){
   const docs=[...new Set([...(t.manufacturerRanges??[]).map(x=>x.source),t.publishedExample?.source].filter(x=>typeof x==='string'&&/^https:\/\//.test(x)))];
   if(docs.length){const section=el('details');section.append(el('summary','Источники диапазонов и примеров'));docs.forEach((url,i)=>{const row=el('p');row.append(el('a','Технический источник '+(i+1),{href:url,target:'_blank',rel:'noopener noreferrer'}));section.append(row)});p.append(section);}
  }
  for(const holder of holders.filter(h=>h.id===t.holderId||h.linkedToolIds.includes(t.id)))p.append(b('Державка '+holder.label,()=>holderDetails(holder,()=>toolDetails(t,isUser,back),t)));
  await showPhoto(p,t.photoId);
  if(ctx.canSelect(t))p.append(b('Выбрать в калькуляторе',()=>{if(ctx.chooseTool(t.id))ctx.close()}));
  if(isUser)p.append(b('Открыть мою библиотеку',()=>ctx.showPersonal(back)));
  p.append(b('Назад',back));dialog(t.label,p);
 }
 const ocrFields=[['vc','Vc, м/мин'],['fn','Fn, мм/об'],['fz','Fz, мм/зуб'],['ap','Ap, мм'],['ae','Ae, мм']];
 const ocrGroups=['P','M','K','N','S','H','other'];
 function toolForm(initial={},attached=null){
  const draft=structuredClone(initial.ranges??{});
  const {form,finish}=formFor('Проверить и сохранить инструмент',async f=>{
   storeGroup(activeGroup);
   const label=f.elements.label.value.trim();if(!label)throw new Error('Введите читаемую маркировку.');
   if(!f.elements.checked.checked)throw new Error('Сверьте поля с этикеткой либо оставьте неизвестные поля пустыми.');
   const photo=f.elements.photo.files[0]??attached;
   const type=f.elements.kind.value;
   const category={turning:'insert',grooving:'grooving-tool',drilling:'drill',milling:'mill',threading:'threading-tool',tap:'tap',reamer:'reamer'}[type];
   const rec={label,designation:label,grade:f.elements.grade.value.trim(),manufacturer:f.elements.manufacturer.value.trim(),
    chipbreaker:f.elements.chipbreaker.value.trim(),type:type==='tap'?'threading':type==='reamer'?'drilling':type,category,status:'user-entered',
    materialGroups:Object.keys(draft).filter(x=>x!=='other'),ranges:draft,materialLabel:f.elements.materialLabel.value.trim(),notes:f.elements.notes.value.trim(),
    provenance:'Поля внесены пользователем после ручной сверки. OCR не подтверждает значения производителя.'};
   for(const k of ['diameter','teeth','noseRadius'])rec[k]=n(f,k);
   const stored=await ctx.db.putWithPhotos('tools',rec,photo?{packagingPhotoId:await photoRecord(photo)}:{});
   await ctx.sync();await ctx.showPersonal(catalog,stored.id);
  },ocr);
  field(form,'label','Маркировка',initial.label,{required:true});field(form,'manufacturer','Производитель',initial.manufacturer);
  field(form,'grade','Сплав',initial.grade);field(form,'chipbreaker','Стружколом',initial.chipbreaker);
  field(form,'kind','Тип инструмента',initial.type??ctx.category(),{choices:[['turning','Точение'],['grooving','Канавки / отрезание'],['drilling','Сверло'],['milling','Фреза'],['threading','Резец для резьбы'],['tap','Метчик'],['reamer','Развёртка']]});
  const group=field(form,'group','Группа ISO',Object.keys(draft)[0]??'other',{choices:ocrGroups.map(x=>[x,x==='other'?'Не указана / вне ISO':x])});
  field(form,'materialLabel','Материал обработки',initial.materialLabel);
  for(const [key,label] of ocrFields)for(const suffix of ['Min','Max'])field(form,key+suffix,label+(suffix==='Min'?' · от':' · до'),'',{inputmode:'decimal'});
  let activeGroup=group.value;
  const msg=el('p',null,{role:'status'});form.append(msg);
  function fill(){const r=draft[activeGroup];for(const [key] of ocrFields){form.elements[key+'Min'].value=r?.[key]?.[0]??'';form.elements[key+'Max'].value=r?.[key]?.[1]??''}
   msg.textContent='Группы с диапазонами: '+(Object.keys(draft).join(', ')||'пока нет');
  }
  function storeGroup(id){const vals={};
   for(const [key] of ocrFields){const min=n(form,key+'Min'),max=n(form,key+'Max');
    if(min===null&&max===null)continue;
    if(min===null||max===null||min>max||min<0||max<=0||(key!=='ap'&&min===0))throw new Error('Группа '+id+': проверьте обе границы '+key.toUpperCase()+'.');
    vals[key]=[min,max];
   }
   if(Object.keys(vals).length)draft[id]=vals;else delete draft[id];
  }
  group.onchange=()=>{try{storeGroup(activeGroup);activeGroup=group.value;fill()}catch(e){group.value=activeGroup;msg.textContent=e.message}};fill();
  for(const [k,l] of [['diameter','Диаметр инструмента, мм'],['teeth','Зубья'],['noseRadius','Радиус вершины, мм']])field(form,k,l,initial[k],{inputmode:'decimal'});
  field(form,'notes','Примечание',initial.notes);field(form,'photo','Заменить фото этикетки','',{type:'file',accept:'image/*'});
  if(attached)form.append(el('p','Исходное фото из распознавания будет сохранено локально.'));
  field(form,'checked','Поля сверены вручную; неизвестные характеристики оставлены пустыми','',{type:'checkbox',required:true});
  form.append(el('p','Запись не считается режимом изготовителя или испытанием на станке.'));finish();
 }
 function ocr(){
  const p=shell(), status=el('p','Фото обрабатывается локально и никуда не отправляется.',{role:'status'});
  const cam=field(p,'camera','Снять камерой','',{type:'file',accept:'image/*',capture:'environment'});
  const pick=field(p,'gallery','Выбрать из галереи','',{type:'file',accept:'image/*'});
  const text=el('textarea',null,{rows:5,placeholder:'Маркировка и диапазоны для проверки'});const notes=el('div',null,{class:'dialog-stack'});
  let attached=null, parsed=null, busy=false, sourceCanvas=null;
  const photoPanel=el('section',null,{class:'ocr-photo-panel',hidden:'','aria-label':'Область этикетки'});
  const rotation=field(photoPanel,'ocr-rotation','Повернуть фото','0',{choices:[['0','Без поворота'],['90','90° вправо'],['180','180°'],['270','90° влево']]});
  const hint=el('p',null,{role:'status'}),stage=el('div');
  const cornerNames=['верхний левый','верхний правый','нижний правый','нижний левый'];
  const coords=el('details');coords.append(el('summary','Задать углы в процентах с клавиатуры'));
  const points=cornerNames.map((label,i)=>[field(coords,'ocr-x-'+i,label+' · X (0–100)','',{inputmode:'decimal'}),field(coords,'ocr-y-'+i,label+' · Y (0–100)','',{inputmode:'decimal'})]);
  for(const pair of points)for (const x of pair)x.placeholder='Не задан';
  const repaint=()=>{
   if(!sourceCanvas)return;
   const canvas=el('canvas',null,{'aria-label':'Фото этикетки. Коснитесь четырёх углов по порядку.'});
   const scale=Math.min(1,720/sourceCanvas.width,700/sourceCanvas.height);
   canvas.width=Math.round(sourceCanvas.width*scale);canvas.height=Math.round(sourceCanvas.height*scale);
   canvas.style.cssText='display:block;max-width:100%;height:auto;margin-inline:auto;border-radius:6px;cursor:crosshair';
   const d=canvas.getContext('2d'); d.drawImage(sourceCanvas,0,0,canvas.width,canvas.height);
   const current=points.map(p=>p.map(x=>number(x.value))).flatMap(([x,y],i)=>x!==null&&y!==null&&x>=0&&x<=100&&y>=0&&y<=100?[[x*canvas.width/100,y*canvas.height/100,i]]:[]);
   const size=Math.max(9,Math.floor(canvas.width/55));
   if(current.length){
    d.lineWidth=2;d.strokeStyle='#ffca26';d.beginPath();
    current.forEach(([x,y],i)=>i?d.lineTo(x,y):d.moveTo(x,y));if(current.length===4)d.closePath();d.stroke();
    for(const [x,y,i] of current){d.fillStyle='#20272d';d.beginPath();d.arc(x,y,size,0,Math.PI*2);d.fill();d.stroke();d.fillStyle='#fff';d.font='bold '+size+'px sans-serif';d.textAlign='center';d.textBaseline='middle';d.fillText(String(i+1),x,y);}
   }
   hint.textContent=current.length===4?'Заданы четыре угла. Распознавание выпрямит область этикетки.':'Автоматически: оставьте углы пустыми. Вручную: по порядку отметьте четыре угла этикетки (1 ↑←, 2 ↑→, 3 ↓→, 4 ↓←). Задано '+current.length+'/4.';
   canvas.onclick=e=>{
    if(busy)return;
    const i=points.findIndex(pair=>pair.some(x=>!x.value.trim()));if(i<0)return;
    const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;
    const clamp=v=>String(Math.round(Math.max(0,Math.min(100,v))*100)/100);
    points[i][0].value=clamp(100*(e.clientX-rect.left)/rect.width);points[i][1].value=clamp(100*(e.clientY-rect.top)/rect.height);repaint();
   };
   stage.replaceChildren(canvas);
  };
  for(const pair of points)for(const input of pair)input.onchange=repaint;
  function clearPoints(){for(const pair of points)for(const input of pair)input.value='';repaint()}
  const progress=e=>{const percent=Number(e?.progress??e);status.textContent=Number.isFinite(percent)?'OCR: '+Math.round(percent*(percent<=1?100:1))+'%':'Подготовка локального OCR…'};
  function check(r){parsed=r;notes.replaceChildren(el('p','Проверьте распознанные поля. Ничего не сохранено.'));
   for(const w of r.warnings??[])notes.append(el('small',String(w)));
   if(r.marking||r.grade||r.manufacturer||r.chipbreaker)notes.append(el('p',[r.marking,r.grade,r.manufacturer,r.chipbreaker].filter(Boolean).join(' · ')));
   if(r.candidates?.length){const list=el('ul');for(const c of r.candidates)list.append(el('li',c.field.toUpperCase()+': '+c.min+'–'+c.max+(c.unit?' '+c.unit:'')+' · '+(c.groups?.join(', ')||'группа не указана')));notes.append(list)}
  }
  const reset=b('Сбросить углы',clearPoints);
  function lock(yes){busy=yes;cam.disabled=pick.disabled=rotation.disabled=reset.disabled=yes;readButton.disabled=yes||!sourceCanvas;for(const pair of points)for(const input of pair)input.disabled=yes}
  const readButton=b('Распознать фото',async()=>{
   if(!attached||busy)return;
   const inputs=points.flat(), any=inputs.some(input=>input.value.trim());
   if(any&&inputs.some(input=>{const v=number(input.value);return v===null||v<0||v>100;}))throw new Error('Заполните все четыре угла числами от 0 до 100 или сбросьте их.');
   const quad=any?points.map(([x,y])=>({x:number(x.value)/100,y:number(y.value)/100})):undefined;
   lock(true);status.textContent='Распознавание…';parsed=null;text.value='';notes.replaceChildren();
   try{const r=await ctx.recognizeLabel(attached,{rotation:Number(rotation.value),quad,onProgress:progress});text.value=r.text??'';check(r);status.textContent='Проверьте распознанное по упаковке.'}
   catch(e){status.textContent=(e.message??'OCR недоступен')+' Доступен ручной ввод.'}finally{lock(false)}
  },{disabled:''});
  photoPanel.append(hint,stage,coords,reset,readButton);
  const prepare=async (file,first=false)=>{
   if(!file||busy)return;
   lock(true);attached=file;sourceCanvas=null;parsed=null;text.value='';notes.replaceChildren();status.textContent='Открываю фото…';
   if(first)rotation.value='0';clearPoints();stage.replaceChildren();
   try{const {prepareLabelPreview}=await import('../ocr/index.js');sourceCanvas=await prepareLabelPreview(file,{rotation:Number(rotation.value)});photoPanel.hidden=false;repaint();
    status.textContent='Можно распознать сразу или настроить область и поворот.'}
   catch(e){photoPanel.hidden=true;status.textContent=(e.message??'Не удалось открыть фото')+' Доступен ручной ввод.'}
   finally{lock(false)}
  };
  cam.onchange=()=>void prepare(cam.files[0],true);pick.onchange=()=>void prepare(pick.files[0],true);rotation.onchange=()=>void prepare(attached);
  const pack=offlinePanel();
  p.append(status,photoPanel,pack,b('Подготовить OCR офлайн',async()=>{try{await ctx.prepareOfflineOCR({onProgress:progress});status.textContent='Пакет OCR полностью загружен.';}catch{status.textContent='Пакет OCR не полностью загружен. Подключитесь к сети и повторите попытку.';}finally{pack.querySelector('button')?.click()}}),text,b('Разобрать текст',()=>check(ctx.parseLabel(text.value))),notes,b('Проверить поля вручную',()=>{
   if(busy)throw new Error('Дождитесь обработки фотографии или вернитесь назад.');
   const r=text.value.trim()?ctx.parseLabel(text.value):parsed;
   const ranges={};
   for(const group of ocrGroups){
    const band={};
    for(const [key] of ocrFields){
     const rows=(r?.candidates??[]).filter(x=>x.field===key&&(group==='other'?!x.groups?.length:x.groups?.includes(group)));
     if(rows.length&&rows.every(x=>x.min===rows[0].min&&x.max===rows[0].max))band[key]=[rows[0].min,rows[0].max];
    }
    if(Object.keys(band).length)ranges[group]=band;
   }
   toolForm({label:r?.marking??'',grade:r?.grade??'',manufacturer:r?.manufacturer??'',chipbreaker:r?.chipbreaker??'',ranges},attached)
  }),b('Назад',settings));
  dialog('С коробочки',p);
 }
 return {modes,saved,settings,toolDetails};
}
