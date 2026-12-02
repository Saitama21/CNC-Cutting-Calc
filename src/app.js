import { operations, fieldMeta, defaults, calculate, resolveEndDiameter } from './calculators/index.js';
import { materials, tools } from '../data/catalog.js';
import { recommendationFor, matchesOperation } from '../data/selector.js';
import { createToolSelector } from './screens/selector.js';
import { createLibraryScreen } from './screens/library.js';
import { openStorage } from './storage/index.js';
import { recognizeLabel, parseLabel, prepareOfflineOCR } from './ocr/index.js';
import { helpContent } from './help/index.js';
import { createScreens } from './screens/dialogs.js';

const $=id=>document.getElementById(id);
const fixedIds={tool:'tnmg160404-gf-pt8020a',material:'aisi304'};
const toolsBase=[{id:'manual',label:'Без выбранной пластины',type:'manual',ranges:{},status:'manual'},...tools];
const defaultProfile={id:'tengyue-ck52pt-y',label:'Tengyue CK52PT-Y',controller:'SINUMERIK 828D · V04.95 SP03 HF02',mainRpm:4000,liveRpm:null,holdingRpm:null,chuckRpm:null,userRpm:null,yAxis:true,liveTool:true,turret:15,wcs:'G54'};
const state={...defaults,...fixedIds,profile:{...defaultProfile,...defaults.profile}};
let userTools=[],profiles=[],db,result,historyTimer;
const toolPrefs={favorite:[],recent:[]};
let prefWrite=Promise.resolve();
const nodes={};
const helpButtons=new Map();
const fieldLabel={diameter:'Диаметр D',vc:'Vc',feed:'F',ap:'Ap',rpmLimit:'Предел G96',endDiameter:'Конечный D',teeth:'Зубья Z',fz:'Fz',length:'Длина L',pitch:'Шаг резьбы',starts:'Заходы',ae:'Ширина Ae',rpmInput:'Заданные обороты S'};
function el(tag,txt,attrs={}){const x=document.createElement(tag);if(txt!=null)x.textContent=txt;for(const [k,v] of Object.entries(attrs)){if(v!=null)x.setAttribute(k,String(v));}return x}
function number(value){if(typeof value==='number')return Number.isFinite(value)?value:null; const s=String(value??'').trim().replace(',','.');return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)&&Number.isFinite(Number(s))?Number(s):null}
function fmt(value,key){if(value===null||value===undefined||!Number.isFinite(value))return '—'; if(['feed','ap','fz','pitch'].includes(key))return value.toFixed(key==='fz'?3:2); return String(Number(value.toFixed(3)))}
const op=()=>operations.find(o=>o.id===state.operation)??operations[0];
const tool=()=>[...toolsBase,...userTools].find(o=>o.id===state.tool)??toolsBase[0];
const material=()=>materials.find(o=>o.id===state.material)??materials[0];
function category(){return ({mill:'milling',tap:'threading'})[op().id]??(op().id.startsWith('thread')?'threading':(op().id.includes('drill')||op().id==='ream')?'drilling':(op().id.startsWith('groove')||op().id==='parting')?'grooving':'turning')}
const canSelect=t=>!!t&&(t.type==='manual'||matchesOperation(t,op()));
function recommendation(){return canSelect(tool())?recommendationFor(tool(),material(),op()):{status:'unconfirmed',ranges:{}}}
function ranges(){return recommendation().ranges??{}}
async function savePrefs(){
 if(!db)return;
 const snapshot={favorite:[...toolPrefs.favorite],recent:[...toolPrefs.recent]};
 const job=prefWrite.then(()=>db.put('settings',{id:'tool-picker',value:snapshot}));
 prefWrite=job.catch(()=>{});await job;
}
async function saveFavorites(ids,id,favorite){
 const personal=userTools.find(x=>x.id===id);
 if(personal){if(!db)throw new Error('Локальное хранилище недоступно.');await db.put('tools',{...personal,favorite});await sync();return}
 ids=ids.filter(x=>!userTools.some(t=>t.id===x));
 const prev=toolPrefs.favorite;
 toolPrefs.favorite=ids;
 try{await savePrefs()}catch(e){toolPrefs.favorite=prev;throw e}
}
function chooseTool(id){
 const target=toolsBase.concat(userTools).find(t=>t.id===id);
 if(!canSelect(target))return false;
 state.tool=id;const t=tool();
 if(['drilling','milling','threading'].includes(category())&&Number.isFinite(t.diameter))state.diameter=t.diameter;
 if(category()==='milling'&&Number.isInteger(t.teeth))state.teeth=t.teeth;
 if(id!=='manual'){
   toolPrefs.recent=[id,...toolPrefs.recent.filter(x=>x!==id)].slice(0,30);
   void savePrefs().catch(storageError);
 }
 renderSelectors();renderFields();refresh(true);
 return true;
}
function calcInput(){
 const t=tool(), incompatible=!canSelect(t);
  const profile={...state.profile};if(profile.id===defaultProfile.id)profile.mainRpm=Number.isFinite(profile.mainRpm)?Math.min(profile.mainRpm,defaultProfile.mainRpm):defaultProfile.mainRpm;
 return {...state,profile,ranges:ranges(), ...(incompatible?{compatible:false}:{})};
}
function fitDialog(){
 const v=window.visualViewport,d=$('dialog');
 if(!v||!d.open)return;
 const top=Math.max(0,v.offsetTop), bottom=Math.max(0,window.innerHeight-top-v.height);
 d.style.setProperty('--dialog-top',top+'px');d.style.setProperty('--dialog-bottom',bottom+'px');d.style.setProperty('--dialog-height',v.height+'px');
 const active=document.activeElement, content=$('dialog-body');
 if(!active?.matches('input, textarea, select')||!content.contains(active))return;
 const field=active.getBoundingClientRect(),body=content.getBoundingClientRect();
 if(field.top<body.top||field.bottom>body.bottom)active.scrollIntoView({block:'nearest',inline:'nearest'});
}
window.visualViewport?.addEventListener('resize',fitDialog);
window.visualViewport?.addEventListener('scroll',fitDialog);
function dialog(title,body){$('dialog-title').textContent=title;$('dialog-body').replaceChildren(body);$('dialog-body').scrollTop=0;if(!$('dialog').open)$('dialog').showModal();fitDialog()}
function showHelp(key){const h=helpContent(key,state);dialog(h.title,h.content)}
function svg(paths){const ns='http://www.w3.org/2000/svg',icon=document.createElementNS(ns,'svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');for(const [d,attrs] of paths){const p=document.createElementNS(ns,'path');p.setAttribute('d',d);for(const [k,v] of Object.entries(attrs??{}))p.setAttribute(k,v);icon.append(p)}return icon}
function info(key,label){const x=el('button',null,{class:'info',type:'button','aria-label':'Справка: '+label});x.append(svg([['M12 2.8a9.2 9.2 0 1 0 0 18.4 9.2 9.2 0 1 0 0-18.4Z M12 11v5.5 M12 7.5v.25']]));x.onclick=()=>showHelp(key);return x}
function resultGlyph(i){return i===0?svg([['M21 6v5h-5 M3 18v-5h5 M4 10a8 8 0 0 1 14-4l3 5 M20 14a8 8 0 0 1-14 4l-3-5']]):svg([['M15 5l7 7-7 7z',{fill:'currentColor',stroke:'none'}],['M3 10v4 M7 10v4 M11 10v4']]);}
function setSelect(select,items,selected){
 select.replaceChildren(...items.map(o=>el('option',o.label,{value:o.id})));select.value=selected;if(!select.value)select.value=items[0]?.id??'';
}
function renderSelectors(){
 const active=tool();
 $('tool-caption').textContent=active.designation??active.label;$('tool').title=active.label;
 setSelect($('material'),materials,state.material);
 setSelect($('operation'),operations,state.operation);
 const operationName=op().id==='turn-rough'?'Наружное точение':op().label;
 $('material-caption').textContent=material().label;$('material').title=material().label;
 $('operation-caption').textContent=operationName;$('operation').title=op().label;
 $('operation').parentElement.dataset.operation=op().id;
}
function usedFields(){
 const base=[...op().fields];
 if(state.mode==='G96'&&!base.includes('rpmLimit'))base.push('rpmLimit');
 if(['drill-enlarge','ream'].includes(op().id))base.push('preDiameter');
 if(op().id==='mill'&&!base.includes('ae'))base.push('ae');
 return base;
}
function limits(key){
 const m=fieldMeta[key]??{};
 if(key==='rpmLimit')return {min:1,max:state.profile.mainRpm??6000,step:1,unit:'об/мин'};
 if(key==='preDiameter')return {min:.1,max:Math.max(1,state.diameter??180),step:.1,unit:'мм'};
 if(key==='rpmInput')return {...m,max:op().spindle==='live'?(state.profile.liveRpm??m.max):(state.profile.mainRpm??m.max)};
 if(key==='diameter'){const maximum=state.profile.diameterMax;const min=op().family==='turning'?Math.min(10,Number.isFinite(maximum)?maximum/2:10):m.min??.1;return {min,max:Math.min(op().family==='turning'?180:m.max??180,maximum??Infinity),step:op().family==='turning'?1:.1,unit:'мм'};}
 const r=ranges();const bound=({feed:state.feedMode==='G95'?r.fn:null,vc:r.vc,ap:r.ap,fz:r.fz,ae:r.ae})[key];
 const unit=key==='feed'?(state.feedMode==='G94'?'мм/мин':'мм/об'):(m.unit||'');
 return key==='feed'&&state.feedMode==='G94'?{min:1,max:1500,step:1,unit}:{min:bound?.[0]??m.min??1,max:bound?.[1]??m.max??1000,step:m.step??1,unit};
}
function exactField(key){
 if(key==='ap'&&resolveEndDiameter(calcInput()).ap!==null)return;
 const current=nodes[key]?.display,title=fieldLabel[key]??fieldMeta[key]?.label??key;
 const form=el('form',null,{class:'dialog-stack'}),label=el('label',title+' '+(limits(key).unit||'')),input=el('input',null,{type:'text',inputmode:'decimal',value:state[key]??'',autocomplete:'off'});
 const msg=el('p','',{role:'alert',id:'exact-field-error'}), save=el('button','Применить',{type:'submit'});
 input.setAttribute('aria-describedby','exact-field-error');label.append(input);form.append(label,msg,save);
 form.onsubmit=e=>{e.preventDefault();const n=number(input.value);
  const message=key==='endDiameter'?resolveEndDiameter({...calcInput(),endDiameter:input.value}).error:
   n===null&&input.value.trim()?'Введите число с точкой или запятой.':null;
  if(message){msg.textContent=message;input.setAttribute('aria-invalid','true');input.focus();return}
  state[key]=n;renderFields();refresh(true);$('dialog').close();(nodes[key]?.display??current)?.focus()};
 dialog('Точное значение',form);input.focus();input.select();
}
function renderFields(){
 for(const k in nodes)delete nodes[k];
 const container=$('fields');container.replaceChildren();
 const keys=usedFields(),primary=keys.slice(0,4),extra=keys.slice(4);
 for(const key of primary) buildField(key,container);
 if(extra.length){
   const more=el('button',extra.includes('rpmLimit')?'Ограничение G96 и доп. параметры':'Доп. параметры ('+extra.length+')',{type:'button',class:'extra-fields'});
   more.onclick=()=>{const wrap=el('div',null,{class:'dialog-stack'});for(const k of extra)buildField(k,wrap);dialog('Параметры операции',wrap)};container.append(more);
 }
}
function buildField(key,container){
 const m=limits(key), title=fieldLabel[key]??fieldMeta[key]?.label??key;
 const row=el('div',null,{class:'field'}),head=el('div',null,{class:'field-head'}),label=el('span',title,{class:'field-label'}),display=el('button',null,{type:'button',class:'field-value','aria-label':'Точный ввод: '+title});
 const slider=el('input',null,{type:'range',min:m.min,max:m.max,step:m.step,'aria-label':title}),scale=el('div',null,{class:'scale','aria-hidden':true});
 const span=m.max-m.min;
 const mid=m.step>0?Number((m.min+Math.round(span/(2*m.step)+1e-12)*m.step).toFixed(10)):(m.min+m.max)/2;
 for(const n of span>0&&mid>m.min&&mid<m.max?[m.min,mid,m.max]:[m.min,m.max]){
  const tick=el('span',fmt(n,key));tick.style.setProperty('--tick',(span>0?100*(n-m.min)/span:0)+'%');scale.append(tick);
 }
 const source=key==='ap'?el('span','По конечному диаметру',{class:'ap-source',id:'ap-source',hidden:''}):null;
 const headingHelp=info(key,title);
 head.append(label,headingHelp);if(source)head.append(source);head.append(display);
 const sliderError=key==='endDiameter'?el('small','',{class:'field-error',role:'alert',id:'end-slider-error',hidden:''}):null;
 row.append(head,slider,scale);if(sliderError)row.append(sliderError);container.append(row);
 display.onclick=()=>exactField(key);
 function value(apOverride=null){
  const locked=!!source&&apOverride!==null;
  const n=locked?apOverride:number(state[key]);const v=Math.min(m.max,Math.max(m.min,n??m.min));slider.value=String(v);
  const position=Number(slider.value),ratio=(position-m.min)/(m.max-m.min||1);
  slider.style.setProperty('--fill',(100*ratio)+'%');slider.style.setProperty('--offset',(ratio>0&&ratio<1?18*(.5-ratio):0)+'px');
  display.replaceChildren(el('span',fmt(n,key),{class:'field-number'}),document.createTextNode(' '),el('span',m.unit,{class:'field-unit'}));
  if(source){
   source.hidden=!locked;slider.disabled=display.disabled=locked;
   for(const control of [slider,display]){if(locked)control.setAttribute('aria-describedby',source.id);else control.removeAttribute('aria-describedby');}
  }
 }
 slider.oninput=()=>{
  if(slider.disabled)return;
  const next=Number(slider.value), message=sliderError&&resolveEndDiameter({...calcInput(),endDiameter:next}).error;
  if(sliderError){sliderError.hidden=!message;sliderError.textContent=message||'';if(message){slider.setAttribute('aria-invalid','true');slider.setAttribute('aria-describedby',sliderError.id);}else{slider.removeAttribute('aria-invalid');slider.removeAttribute('aria-describedby');}}
  if(message){value();return}
  state[key]=next;if(key!=='ap')value();refresh(true);
 };
 nodes[key]={display,slider,value};value();
}
function resultValue(x,i){
 if(!Number.isFinite(x.value))return '—';
 if(x.unit==='об/мин')return x.value.toFixed(0);
 if(x.unit==='мм/мин')return x.value.toFixed(1);
 if(x.unit==='м/мин')return String(Number(x.value.toFixed(1)));
 if(x.unit==='мин')return x.value.toFixed(2);
 if(x.unit==='мм/зуб')return x.value.toFixed(3);
 if(x.unit==='мм/об'||x.unit==='мм')return x.value.toFixed(2);
 return String(Number(x.value.toFixed(2)));
}
function refresh(persist=false){
 const input=calcInput();
 result=calculate(input);
 nodes.ap?.value(result.ok?(result.apFromEndDiameter?result.ap:null):resolveEndDiameter(input).ap);
 if(Number.isFinite(state.profile.diameterMax)&&state.diameter>state.profile.diameterMax)result={...result,ok:false,errors:[...(result.errors??[]),'Диаметр выше подтверждённого предела профиля.'],cards:[]};
 const fallback=[{label:'Обороты S',unit:'об/мин'},{label:'Подача '+state.feedMode,unit:''},{label:'Результат',unit:''},{label:'Мин. подача',unit:'мм/мин'}];
 const presentation=result.cards?.length?result.cards.slice(0,4):fallback;
 $('results').replaceChildren(...presentation.map((x,i)=>{
  const card=el('section',null,{class:'result'+(i===0?' result-major':'')});const title=({0:state.mode==='G96'?'Скорость S':'Обороты S',1:op().id==='mill'?x.label:(state.feedMode==='G95'?'Подача F':'Подача G94'),3:x.unit==='мм/мин'?'Минутная подача':x.label})[i]??x.label;
  const h=el('div',null,{class:'result-head'});h.append(el('span',title,{class:'result-title'}),info(i===0?(state.mode==='G96'?'vc':'rpm'):i===1?(op().id==='mill'?'fz':op().family==='threading'?'threadLead':'feed'):i===2?({'Съём по диаметру':'deltaDiameter','Ход резьбы':'threadLead','Радиальный ход':'travel','Диаметр инструмента':'diameter','Припуск на сторону':'preDiameter','Эффективные зубья':'teeth'}[x.label]??'ap'):(x.unit==='мм/мин'?'vf':x.unit==='мин'?'time':'effectiveVc'),title));
  if(i<2){const glyph=resultGlyph(i);glyph.setAttribute('class','result-glyph');h.append(glyph);}
  card.append(h,el('strong',resultValue(x,i),{class:'result-value'}),el('span',x.unit??'',{class:'result-unit'}));return card;
 }));
 $('copy').disabled=!result.ok; const critical=(result.errors??[]), warnings=(result.warnings??[]);
 const baseline=!Number.isFinite(result.timeMinutes)&&tool().status==='package-verified'&&op().id==='turn-rough'&&state.mode==='G97'&&!critical.length&&result.rangeStatus==='within'&&result.rpm===result.theoreticalRpm;
 const status=$('status');status.hidden=baseline||(!critical.length&&!warnings.length);status.textContent=critical.length?'Ошибка расчёта · подробнее':warnings.length?'Проверить ограничения · подробнее':'';
 status.onclick=()=>showNotices();$('toggle-mode').setAttribute('aria-pressed',String(state.mode==='G96'));
 if(persist&&db){
   const snapshot=copyInput();
   void db.put('settings',{id:'last',value:snapshot}).catch(storageError);
   clearTimeout(historyTimer);if(result.ok)historyTimer=setTimeout(()=>void record(snapshot),600);
 }
}
function showNotices(){
 const p=el('div',null,{class:'dialog-stack'});
 if(Number.isFinite(result.timeMinutes))p.append(el('p','Рабочий проход: '+result.timeMinutes.toFixed(2)+' мин (без вспомогательных движений).'));
 if(Number.isFinite(result.effectiveVc))p.append(el('p','Фактическая Vc при расчётном диаметре: '+result.effectiveVc.toFixed(1)+' м/мин.'));
 const review=recommendation(), sourceLabels={manufacturer:'Данные изготовителя',packaging:'Диапазоны по этикетке',package:'Диапазоны по этикетке','package-verified':'Диапазоны по этикетке',user:'Пользовательские диапазоны','user-entered':'Пользовательские диапазоны',manual:'Ручной ввод'};
 if(tool().status==='user-entered'&&Object.keys(tool().ranges??{}).length)p.append(el('p','Заметки: ваши диапазоны хранятся в «Мой инструмент». Они не считаются рекомендацией изготовителя.'));
 const units={vc:'м/мин',fn:'мм/об',fz:'мм/зуб',ap:'мм',ae:'мм'};
 p.append(el('p',(sourceLabels[review.status]??'Ручной ввод / неподтверждённые данные')+(review.note?' · '+review.note:'')));
 for(const [key,range] of Object.entries(ranges()))p.append(el('p',key.toUpperCase()+': '+range.join('–')+' '+(units[key]??'')));
 for(const s of [...(result.errors||[]),...(result.warnings||[]), 'Числа не подтверждают пригодность и не заменяют проверку установщика.'])p.append(el('p',typeof s==='string'?s:s.message));
 dialog('Расчёт и допущения',p);
}
function copyInput(){return JSON.parse(JSON.stringify(state))}
function storageError(e){const s=$('status');s.hidden=false;s.textContent='Локальное хранилище недоступно';s.title=String(e.message||e)}
async function record(input){
 try{
  const key=JSON.stringify(input); let h=2166136261;for(const c of key)h=Math.imul(h^c.charCodeAt(0),16777619); const id='hist-'+(h>>>0).toString(36);
  await db.put('history',{id,date:new Date().toISOString(),input,label:(operations.find(x=>x.id===input.operation)?.label??input.operation)+' · '+input.diameter+' мм'});
 }catch(e){storageError(e)}
}
async function copy(){
 if(!result.ok)return;
 const lines=['ShopTurn · параметры для ручного ввода, не NC-программа',op().label,tool().label,material().label,state.profile.wcs||'G54','Шпиндель: '+state.mode+'; подача: '+state.feedMode];
 for(const x of result.cards)if(Number.isFinite(x.value)){if(x.unit==='об/мин'&&result.programmedRpm==null){lines.push('Целое значение S для переноса не определено.');continue}lines.push(x.label+': '+(x.unit==='об/мин'?result.programmedRpm:resultValue(x,0))+' '+x.unit);}
 if(Number.isFinite(result.ap))lines.push('Ap: '+fmt(result.ap,'ap')+' мм');
 if(state.mode==='G96')lines.push('Указанный предел: '+state.rpmLimit+' об/мин');
 if(result.rpmCap!=null)lines.push('Учтённый предел: '+Math.floor(result.rpmCap)+' об/мин');
 if(Number.isFinite(result.timeMinutes))lines.push('Рабочий проход: '+result.timeMinutes.toFixed(2)+' мин, без вспомогательных движений.');
 for(const w of result.warnings??[])lines.push('Проверить: '+(typeof w==='string'?w:w.message));
 if(tool().status==='package-verified')lines.push('Диапазоны сверены по фото этикетки. Производитель и режим на станке не подтверждены.');
 lines.push('Не проверено на станке. Сверить инструмент, закрепление и допуски.');
 const value=lines.join('\n');
 try{await navigator.clipboard.writeText(value);const b=$('copy');const old=b.getAttribute('aria-label');b.setAttribute('aria-label','Скопировано');b.classList.add('copied');setTimeout(()=>{b.setAttribute('aria-label',old||'Копировать');b.classList.remove('copied')},900);}
 catch{const t=el('textarea',null,{readonly:true,rows:12});t.value=value;dialog('Параметры для копирования',t);t.select()}
 if(db)void record(copyInput());
}
function restore(input){
 const x={...defaults,...fixedIds,rpmInput:null,ae:null,preDiameter:null,...input,profile:{...defaultProfile,...input.profile}};
 Object.assign(state,x);renderSelectors();renderFields();refresh(true);
}
async function sync(){
 if(!db)return;
 [userTools,profiles]=await Promise.all([db.list('tools'),db.list('profiles')]);
 renderSelectors();
}
const close=()=>$('dialog').close();
let selector,library;
const screens=createScreens({el,dialog,number,validateEndDiameter:endDiameter=>resolveEndDiameter({...calcInput(),endDiameter}).error,copyInput,restore,sync,storageError,tool,material,operations,category,chooseTool,recognizeLabel,parseLabel,prepareOfflineOCR,
 get db(){return db},get profiles(){return profiles},get state(){return state},get result(){return result},defaultProfile,canSelect, close, showPicker:opts=>selector.open(opts), showPersonal:async(back,id)=>{await library.open({back});if(id)await library.detail(id)},afterChange:()=>{renderSelectors();renderFields();refresh(true)}});
library=createLibraryScreen({get db(){return db},el,dialog,sync,defaultProfile,get state(){return state},canSelect,onUseManual:()=>{chooseTool('manual');close()},onSelect:t=>{if(chooseTool(typeof t==='string'?t:t.id))close()},onBack:()=>screens.settings()});
selector=createToolSelector({el,dialog,operations,selected:()=>state.tool,canSelect,getPersonal:()=>userTools,
 loadToolsState:()=>({favorite:toolPrefs.favorite,recent:toolPrefs.recent}),saveFavorites,
 choose:id=>{if(chooseTool(id))close()},details:(...args)=>screens.toolDetails(...args),showPersonal:back=>library.open({back})});
$('close-dialog').addEventListener('click',()=>$('dialog').close());
$('dialog').addEventListener('click',e=>{if(e.target===$('dialog'))$('dialog').close()});
$('tool').onclick=()=>void selector.open().catch(storageError);
$('material').onchange=()=>{state.material=$('material').value;renderSelectors();renderFields();refresh(true)};
$('operation').onchange=()=>{state.operation=$('operation').value; if(!op().css&&state.mode==='G96')state.mode='G97';const previous=state.feedMode;state.feedMode=op().id==='mill'?'G94':'G95';if(previous==='G94'&&state.feedMode==='G95')state.feed=op().family==='threading'?defaults.feed:null; state.rpmInput=null;state.endDiameter=null;state.preDiameter=null;state.length=null;if(!canSelect(tool()))state.tool='manual'; renderSelectors();renderFields();refresh(true)};
$('menu').onclick=()=>{const panel=el('div',null,{class:'dialog-stack dialog-menu'});for(const [label,action] of [['Подобрать пластину',()=>selector.open()],['Мой инструмент',()=>library.open()],['Сохранённые режимы',()=>screens.saved()],['Настройки',()=>screens.settings()],['Расчёт и допущения',()=>showNotices()]]){const button=el('button',label,{type:'button'});button.onclick=()=>void Promise.resolve().then(action).catch(storageError);panel.append(button);}dialog('Меню',panel);};
$('toggle-mode').onclick=()=>screens.modes();
$('copy').onclick=()=>void copy();$('saved').onclick=()=>void screens.saved().catch(storageError);$('settings').onclick=()=>void screens.settings().catch(storageError);
renderSelectors();renderFields();refresh();
void (async()=>{try{db=await openStorage();await sync();const [previous,prefs]=await Promise.all([db.get('settings','last'),db.get('settings','tool-picker')]);if(prefs?.value){for(const key of ['favorite','recent'])if(Array.isArray(prefs.value[key]))toolPrefs[key]=prefs.value[key].filter(x=>typeof x==='string');}if(previous?.value)restore(previous.value);}catch(e){storageError(e)}})();
if('serviceWorker'in navigator)navigator.serviceWorker.register(new URL('../sw.js',import.meta.url),{updateViaCache:'none'}).catch(e=>console.warn('Офлайн-пакет:',e.message));
