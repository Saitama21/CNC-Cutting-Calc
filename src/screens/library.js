import {photoRecord} from '../storage/index.js';

export const TOOL_CATEGORIES=Object.freeze([
 ['insert','Режущие пластины','turning'],['external-holder','Наружные державки','holder'],
 ['boring-holder','Расточные державки','holder'],['grooving-tool','Канавочные резцы','grooving'],
 ['parting-tool','Отрезные резцы','grooving'],['threading-tool','Резьбовые резцы','threading'],
 ['drill','Свёрла','drilling'],['mill','Фрезы','milling'],['tap','Метчики','threading'],
 ['reamer','Развёртки','drilling'],['live-tool','Приводной инструмент','holder'],['fixture','Вспомогательная оснастка','fixture']
].map(([id,label,type])=>Object.freeze({id,label,type})));
const table=new Map(TOOL_CATEGORIES.map(x=>[x.id,x]));
const toolsByOldType={turning:'insert',grooving:'grooving-tool',drilling:'drill',milling:'mill',threading:'threading-tool',holder:'external-holder',fixture:'fixture'};
const normalized=x=>String(x??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/[\p{Dash_Punctuation}\s]/gu,'');
export function categorizeTool(record){return table.get(record.category)??table.get(toolsByOldType[record.type])??table.get('insert')}
export function searchMyTools(records,{query='',category='',favorite=false}={}){
 const q=normalized(query);
 return records.filter(x=>(!category||categorizeTool(x).id===category)&&(!favorite||x.favorite===true)&&(!q||[x.label,x.name,x.marking,x.grade,x.manufacturer,x.compatibility,x.provenance,x.materialLabel].some(v=>normalized(v).includes(q))))
  .sort((a,b)=>Number(Boolean(b.favorite))-Number(Boolean(a.favorite))||String(a.label??a.name).localeCompare(String(b.label??b.name),'ru'));
}
const decimal=v=>{
 const raw=String(v??'').trim().replace(',','.');
 if(!raw)return null;
 if(!/^[+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)||!Number.isFinite(Number(raw))) throw new Error('Введите число с точкой или запятой.');
 return Number(raw);
};
export function prepareToolRecord(values,previous={},profile={}){
 const model=table.get(values.category);
 if(!model)throw new Error('Выберите категорию инструмента.');
 const label=String(values.label??'').trim();
 if(!label)throw new Error('Укажите маркировку.');
 const turretSlot=decimal(values.turretSlot);
 if(turretSlot!=null&&(!Number.isInteger(turretSlot)||turretSlot<=0||Number.isInteger(profile.turret)&&turretSlot>profile.turret)) throw new Error('Введите допустимую целую позицию револьверной головки.');
 const insertOperations=['turning','grooving','drilling','milling','threading'];
 const type=model.id==='insert'&&insertOperations.includes(values.insertOperation)?values.insertOperation:model.type;
 const item={...previous,category:model.id,type,label,...(previous.designation?{designation:label}:{}),turretSlot,favorite:!!values.favorite,status:'user-entered'};
 // Existing numeric ranges are never silently carried over to a different operation family.
 if(values.resetRanges===true || (previous.type && previous.type!==type)) item.ranges={};
 for(const name of ['manufacturer','grade','chipbreaker','specs','compatibility','notes','provenance','materialLabel'])item[name]=String(values[name]??'').trim();
 for(const name of ['diameter','teeth','noseRadius']){
  item[name]=decimal(values[name]);
  if(item[name]!=null && (item[name]<0||name!=='noseRadius'&&item[name]===0||name==='teeth'&&!Number.isInteger(item[name])))throw new Error('Проверьте диаметр, радиус и количество зубьев.');
 }
 item.checkedModeIds=[...new Set(values.checkedModeIds??[])];
 const group=values.rangeGroup;
 if(group) {
  if(!['P','M','K','N','S','H','other'].includes(group))throw new Error('Выберите группу материалов.');
  const ranges={...(item.ranges??{})};const band={};
  for(const [key,alias] of [['vc','vc'],['fn','fn'],['fz','fz'],['ap','ap'],['ae','ae']]){
   const min=decimal(values[alias+'Min']),max=decimal(values[alias+'Max']);
   if(min===null&&max===null)continue;
   if(min===null||max===null||min>max||max<=0||(key!=='ap'&&min<=0))throw new Error('Проверьте обе границы диапазона '+alias+'.');
   band[key]=[min,max];
  }
  if(Object.keys(band).length)ranges[group]=band;else delete ranges[group];
  item.ranges=ranges;
 }
 return item;
}

const numericInputSignature=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
/** Existing machining evidence must not silently transfer to edited parameters. */
export function reviseSavedMode(previous,{input=previous.input,name=previous.name,favorite=previous.favorite,resultNotes=previous.resultNotes,duplicate=false}={}){
 const {id,createdAt,updatedAt,...old}=previous;
 const changed=numericInputSignature(previous.input)!==numericInputSignature(input);
 const record={...old,name:String(name??'').trim(),input,favorite:!!favorite,resultNotes:String(resultNotes??'')};
 if(!duplicate&&id)record.id=id;
 if(changed){
  record.tags=[];record.photoId=null;record.resultNotes='';
 }
 return record;
}

export function createLibraryScreen(ctx){
 const {el,dialog}=ctx;
 const view={query:'',category:'',favorite:false};
 let navigationBack;
 const fallbackBack=()=> (navigationBack??ctx.onBack)?.();
 const region=()=>el('div',null,{class:'dialog-stack'});
 function alert(parent,txt){let n=parent.querySelector(':scope > [role=alert]');if(!n){n=el('p',null,{role:'alert'});parent.append(n)}n.textContent=txt}
 function button(label,action,attrs={}){
  const n=el('button',label,{type:'button',...attrs});
  n.onclick=async()=>{try{await action()}catch(e){if(n.parentElement)alert(n.parentElement,e.message??String(e));else throw e}};
  return n;
 }
 function control(root,key,label,value='',opt={}){
  const wrapper=el('label',label,{class:'dialog-label'});
  let input=el(opt.options?'select':opt.multiline?'textarea':'input',null,{name:key,...(opt.options||opt.multiline?{}:{type:opt.type??'text'}),inputmode:opt.inputmode??null,accept:opt.accept??null,maxlength:opt.maxlength??null,'aria-label':label});
  if(opt.options)for(const [id,name] of opt.options)input.append(el('option',name,{value:id}));
  if(opt.type==='checkbox')input.checked=!!value;else if(opt.type!=='file')input.value=value??'';
  if(opt.required)input.required=true;
  wrapper.append(input);root.append(wrapper);return input;
 }
 function actions(){return el('div',null,{class:'dialog-actions'})}
 async function showPhotos(p,item){
  for(const [label,id] of [['Фото инструмента',item.toolPhotoId],['Фото упаковки',item.packagingPhotoId??item.photoId]]){
   if(!id)continue;
   const file=await ctx.db.get('photos',id);
   if(file){p.append(el('p',label),el('img',null,{class:'saved-photo',alt:label,src:file.dataURL}));}
  }
 }
 async function open(options={}){
  if(!ctx.db)throw new Error('Локальная библиотека недоступна.');
  const {back,...filters}=options;if(Object.hasOwn(options,'back'))navigationBack=typeof back==='function'?back:undefined;
  Object.assign(view,filters);const p=region(), h=actions();
  const q=control(p,'my-query','Поиск в моём инструменте',view.query,{type:'search'});
  const category=control(p,'my-category','Категория',view.category,{options:[['','Все категории'],...TOOL_CATEGORIES.map(x=>[x.id,x.label])]});
  const favorite=control(p,'my-favorite','Только избранное',view.favorite,{type:'checkbox'});
  h.append(button('Добавить инструмент',()=>edit()),button('Общая база',fallbackBack));p.append(h);
  if(ctx.onUseManual)p.append(button('Без выбранной пластины',()=>ctx.onUseManual()));
  const results=region(), items=await ctx.db.list('tools');p.append(results);
  function render(){
   Object.assign(view,{query:q.value,category:category.value,favorite:favorite.checked});const found=searchMyTools(items,view);
   results.replaceChildren(el('p','Показано '+Math.min(100,found.length)+' из '+found.length+' · всего '+items.length));
   for(const x of found.slice(0,100))results.append(button((x.favorite?'★ ':'')+(x.label??x.name)+' · '+categorizeTool(x).label,()=>detail(x.id)));
  }
  q.oninput=render; category.onchange=render;favorite.onchange=render;render();
  const backup=actions();
  backup.append(button('Экспорт библиотеки JSON',async()=>{
   const file=new Blob([await ctx.db.exportJSON({toolsOnly:true})],{type:'application/json'});
   const url=URL.createObjectURL(file),a=el('a',null,{href:url,download:'cnc-my-tools.json'});a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  }));p.append(backup);
  const importFile=control(p,'my-import','Импорт JSON (добавить новые записи)','',{type:'file',accept:'.json,application/json'});
  importFile.onchange=async()=>{
   try{
    const file=importFile.files[0];if(!file)return;
    if(file.size>25*1024*1024)throw new Error('Файл больше 25 МБ.');
    const copy=JSON.parse(await file.text());
    if(copy.scope!=='tools')throw new Error('Это не копия «Мой инструмент». Полную копию импортируйте в настройках.');
    const changes=await ctx.db.importJSON(JSON.stringify(copy));await ctx.sync?.();await open();
    ctx.notice?.('Новых инструментов: '+(changes.find(x=>x.store==='tools')?.imported??0));
   }catch(e){alert(p,e.message??String(e));}
  };
  dialog('Мой инструмент',p);
 }
 async function detail(id){
  const item=typeof id==='string'?await ctx.db.get('tools',id):id;
  if(!item)return open();
  const p=region(), cat=categorizeTool(item);
  p.append(el('p',[cat.label,item.manufacturer,item.grade].filter(Boolean).join(' · ')));
  if(item.turretSlot!=null)p.append(el('p','Позиция револьверной головки: '+item.turretSlot));
  for(const [key,label] of [['specs','Технические характеристики'],['compatibility','Совместимость (заметки пользователя)'],['provenance','Источник'],['notes','Примечания']]){
   if(item[key])p.append(el('h3',label),el('p',item[key]));
  }
  await showPhotos(p,item);
  if(item.checkedModeIds?.length){
   p.append(el('h3','Режимы, отмеченные пользователем как проверенные'));
   for(const modeId of item.checkedModeIds){
    const mode=await ctx.db.get('modes',modeId);
    if(!mode)continue;
    if(!mode.tags?.includes('Проверен на станке')){p.append(el('p',mode.name+' · отметка проверки снята'));continue;}
    const inputs=mode.input??{};
    const summary=[['D',inputs.diameter,'мм'],['Vc',inputs.vc,'м/мин'],['F',inputs.feed,inputs.feedMode==='G94'?'мм/мин':'мм/об'],['Ap',inputs.ap,'мм']].filter(([,v])=>Number.isFinite(v)).map(([k,v,u])=>k+' '+v+' '+u);
    p.append(el('p',mode.name+(summary.length?' · '+summary.join(' / '):'')));
   }
  }
  const bar=actions();if(ctx.onSelect&&!['holder','fixture'].includes(item.type??cat.type)&&(!ctx.canSelect||ctx.canSelect(item)))bar.append(button('Выбрать в калькуляторе',()=>ctx.onSelect(item)));
  bar.append(button('Редактировать',()=>edit(item)),button(item.favorite?'Убрать из избранного':'В избранное',async()=>{
   const updated=await ctx.db.put('tools',{...item,favorite:!item.favorite});await ctx.sync?.();await detail(updated);
  }),button('Дублировать',async()=>{
   const {id:reserved,createdAt,updatedAt,...copy}=item;
   const saved=await ctx.db.put('tools',{...copy,label:item.label+' (копия)',turretSlot:null,checkedModeIds:[]}); await ctx.sync?.();await detail(saved);
  }),button('Удалить',async()=>{
   if(!confirm('Удалить только запись инструмента? История и сохранённые режимы останутся.'))return;
   await ctx.db.remove('tools',item.id);await ctx.sync?.();await open();
  }),button('Назад',()=>open()));p.append(bar);dialog(item.label??item.name,p);
 }
 async function edit(previous={}){
  const form=el('form',null,{class:'dialog-stack'});
  control(form,'label','Маркировка',previous.label??previous.name,{required:true,maxlength:400});
  const category=control(form,'category','Категория',categorizeTool(previous).id,{options:TOOL_CATEGORIES.map(x=>[x.id,x.label])});
  const insertOperation=control(form,'insertOperation','Операция для пластины',previous.type??'turning',{options:[['turning','Точение'],['grooving','Канавки / отрезание'],['drilling','Сверление'],['milling','Фрезерование'],['threading','Резьба']]});
  if(!insertOperation.value)insertOperation.value='turning';
  const setInsert=()=>{insertOperation.parentElement.hidden=category.value!=='insert';};category.onchange=setInsert;setInsert();
  for(const [key,label] of [['manufacturer','Производитель'],['grade','Марка сплава'],['chipbreaker','Стружколом'],['materialLabel','Материал обработки'],['specs','Технические характеристики'],['compatibility','Совместимые пластины / державки'],['provenance','Источник характеристик'],['notes','Примечания']]){
   control(form,key,label,previous[key],{maxlength:4000,multiline:['specs','compatibility','notes'].includes(key)});
  }
  for(const [key,label] of [['turretSlot','Номер позиции револьверной головки'],['diameter','Диаметр инструмента, мм'],['teeth','Число зубьев'],['noseRadius','Радиус вершины, мм']])control(form,key,label,previous[key],{inputmode:key==='turretSlot'||key==='teeth'?'numeric':'decimal'});
  control(form,'favorite','Избранное',previous.favorite,{type:'checkbox'});
  await showPhotos(form,previous);
  control(form,'toolPhoto','Фото инструмента','',{type:'file',accept:'image/*'});
  control(form,'packagingPhoto','Фото упаковки','',{type:'file',accept:'image/*'});
  if(previous.toolPhotoId)control(form,'clearToolPhoto','Убрать прежнее фото инструмента',false,{type:'checkbox'});
  if(previous.packagingPhotoId||previous.photoId)control(form,'clearPackagingPhoto','Убрать прежнее фото упаковки',false,{type:'checkbox'});
  const rangePanel=el('details');rangePanel.append(el('summary','Сохранить пользовательские диапазоны'));
  const rangeGroup=control(rangePanel,'rangeGroup','Группа материала','',{options:[['','Оставить диапазоны без изменений'],...['P','M','K','N','S','H','other'].map(k=>[k,k==='other'?'Вне ISO':k])]});
  const grid=region();rangePanel.append(grid);form.append(rangePanel);
  const keys=['vc','fn','fz','ap','ae'];
  for(const [i,key] of keys.entries())for(const [j,suffix] of ['Min','Max'].entries())control(grid,key+suffix,['Vc, м/мин','Fn, мм/об','Fz, мм/зуб','Ap, мм','Ae, мм'][i]+(j?' · до':' · от'),'',{inputmode:'decimal'});
  function changeGroup(){
   grid.hidden=!rangeGroup.value;
   for(const key of keys){const old=previous.ranges?.[rangeGroup.value]??{};const b=old[key]??(key==='ap'?old.depth:key==='fn'&&previous.type!=='milling'||key==='fz'&&previous.type==='milling'?old.feed:null);form.elements[key+'Min'].value=b?.[0]??'';form.elements[key+'Max'].value=b?.[1]??'';}
  }
  rangeGroup.onchange=changeGroup;changeGroup();
  const modes=(await ctx.db.list('modes')).filter(x=>x.tags?.includes('Проверен на станке')&&(!previous.id||x.input?.tool===previous.id||previous.checkedModeIds?.includes(x.id)));
  if(modes.length){
   const section=el('details');section.append(el('summary','Связать пользовательские режимы, проверенные на станке'));
   for(const mode of modes){const node=control(section,'checkedModeIds',mode.name,previous.checkedModeIds?.includes(mode.id),{type:'checkbox'});node.value=mode.id;}
   form.append(section);
  }
  const bar=actions(),submit=el('button','Сохранить',{type:'submit'});
  bar.append(button('Назад',()=>previous.id?detail(previous.id):open()),submit);form.append(bar);
  form.onsubmit=async event=>{
   event.preventDefault();submit.disabled=true;
   try{
    const data=new FormData(form), raw={...Object.fromEntries(data),checkedModeIds:data.getAll('checkedModeIds')};
    // Keep references not presented in this view; e.g. the original backup may have only a subset of saved modes.
    const listed=new Set(modes.map(m=>m.id));raw.checkedModeIds.push(...(previous.checkedModeIds??[]).filter(x=>!listed.has(x)));
    const updated=prepareToolRecord(raw,previous,ctx.state?.profile??ctx.defaultProfile);
    if(previous.type&&updated.type!==previous.type&&Object.keys(previous.ranges??{}).length&&!confirm('Категория изменила тип операции. Сохранить без старых диапазонов?'))return;
    const photos={};
    for(const [key,field,clear] of [['toolPhotoId','toolPhoto','clearToolPhoto'],['packagingPhotoId','packagingPhoto','clearPackagingPhoto']]){
     const file=form.elements[field].files[0];if(file)photos[key]=await photoRecord(file);else if(form.elements[clear]?.checked)photos[key]=null;
    }
    const saved=await ctx.db.putWithPhotos('tools',updated,photos);await ctx.sync?.();await detail(saved);
   }catch(e){alert(form,e.message??String(e));}finally{submit.disabled=false;}
  };
  dialog(previous.id?'Редактировать инструмент':'Новый инструмент',form);
 }
 return {open,detail,edit};
}
