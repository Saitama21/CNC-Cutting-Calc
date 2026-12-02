import { operations, fieldMeta, defaults, calculate } from './calculators/index.js';
import { materials, tools, rangesFor } from '../data/catalog.js';
import { openStorage } from './storage/index.js';
import { recognizeLabel, parseLabel, prepareOfflineOCR } from './ocr/index.js';
import { helpContent } from './help/index.js';
import { createScreens } from './screens/dialogs.js';

const $=id=>document.getElementById(id);
const fixedIds={tool:'tnmg160404-gf-pt8020a',material:'aisi304'};
const toolsBase=[{id:'manual',label:'Без выбранной пластины',type:'manual',ranges:{},status:'manual'},...tools];
const defaultProfile={id:'tengyue-ck52pt-y',label:'Tengyue CK52PT-Y',controller:'SINUMERIK 828D · V04.95 SP03 HF02',mainRpm:4000,liveRpm:null,holdingRpm:null,chuckRpm:null,userRpm:null,yAxis:true,liveTool:true,turret:15,wcs:'G54'};
const state={...defaults,...fixedIds,profile:{...defaultProfile,...defaults.profile}};
let userTools=[],profiles=[],db,result,historyTimer,selectedField=null;
const nodes={};
const helpButtons=new Map();
const fieldLabel={diameter:'Диаметр D',vc:'Vc',feed:'F',ap:'Ap',rpmLimit:'Предел G96',endDiameter:'Конечный D',teeth:'Зубья Z',fz:'Fz',length:'Длина L',pitch:'Шаг резьбы',starts:'Заходы'};
function el(tag,txt,attrs={}){const x=document.createElement(tag);if(txt!=null)x.textContent=txt;for(const [k,v] of Object.entries(attrs)){if(v!=null)x.setAttribute(k,String(v));}return x}
function number(value){if(typeof value==='number')return Number.isFinite(value)?value:null; const s=String(value??'').trim().replace(',','.');return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)&&Number.isFinite(Number(s))?Number(s):null}
function fmt(value,key){if(value===null||value===undefined||!Number.isFinite(value))return '—'; if(['feed','ap','fz','pitch'].includes(key))return value.toFixed(key==='fz'?3:2); return String(Number(value.toFixed(3)))}
const op=()=>operations.find(o=>o.id===state.operation)??operations[0];
const tool=()=>[...toolsBase,...userTools].find(o=>o.id===state.tool)??toolsBase[0];
const material=()=>materials.find(o=>o.id===state.material)??materials[0];
function category(){return ({mill:'milling',tap:'threading'})[op().id]??(op().id.startsWith('thread')?'threading':(op().id.includes('drill')||op().id==='ream')?'drilling':(op().id.startsWith('groove')||op().id==='parting')?'grooving':'turning')}
function ranges(){
 const r=rangesFor(tool(),material());
 if(!r || (tool().type!=='manual'&&tool().type!==category())) return {};
 const out={};
 for (const [dest,src] of [['vc','vc'],['ap','depth'],['fn','feed'],['fz','fz']])if(r[src])out[dest]=r[src];
 if(category()==='milling'&&!out.fz&&r.feed){out.fz=r.feed;delete out.fn}
 return out;
}
function chooseTool(id){
 state.tool=id;const t=tool();
 if(['drilling','milling','threading'].includes(category())&&Number.isFinite(t.diameter))state.diameter=t.diameter;
 if(category()==='milling'&&Number.isInteger(t.teeth))state.teeth=t.teeth;
 renderSelectors();renderFields();refresh(true);
}
function calcInput(){
 const t=tool(), incompatible=t.type!=='manual'&&t.type!==category();
 return {...state,ranges:ranges(), ...(incompatible?{compatible:false}:{})};
}
function dialog(title,body){$('dialog-title').textContent=title;$('dialog-body').replaceChildren(body);if(!$('dialog').open)$('dialog').showModal()}
function showHelp(key){const h=helpContent(key,state);dialog(h.title,h.content)}
function info(key,label){const x=el('button','ⓘ',{class:'info',type:'button','aria-label':'Справка: '+label});x.onclick=()=>showHelp(key);return x}
function setSelect(select,items,selected){
 select.replaceChildren(...items.map(o=>el('option',o.label,{value:o.id})));select.value=selected;if(!select.value)select.value=items[0]?.id??'';
}
function renderSelectors(){
 const list=toolsBase.concat(userTools);const compatible=list.filter(t=>t.type==='manual'||t.type===category()||t.id===state.tool);
 setSelect($('tool'),compatible,state.tool);setSelect($('material'),materials,state.material);
 setSelect($('operation'),operations.map(x=>({...x,label:x.id==='turn-rough'?'Точение':x.label})),state.operation);
}
function usedFields(){
 const base=[...op().fields];
 if(state.mode==='G96'&&!base.includes('rpmLimit'))base.push('rpmLimit');
 if(['drill-enlarge','ream'].includes(op().id))base.push('preDiameter');
 if(['facing','parting'].includes(op().id))base.push('ap');
 if(op().id.startsWith('groove'))base.push('width');

 if(state.mode==='G96'&&op().css&&!base.includes('endDiameter'))base.push('endDiameter');
 return base;
}
function limits(key){
 const m=fieldMeta[key]??{};
 if(key==='rpmLimit')return {min:1,max:state.profile.mainRpm??6000,step:1,unit:'об/мин'};
 if(key==='preDiameter')return {min:.1,max:Math.max(1,state.diameter??180),step:.1,unit:'мм'};
 if(key==='diameter'){const maximum=state.profile.diameterMax;const min=op().family==='turning'?Math.min(10,Number.isFinite(maximum)?maximum/2:10):m.min??.1;return {min,max:Math.min(op().family==='turning'?180:m.max??180,maximum??Infinity),step:op().family==='turning'?1:.1,unit:'мм'};}
 const r=ranges();const bound=({feed:state.feedMode==='G95'?r.fn:null,vc:r.vc,ap:r.ap,fz:r.fz})[key];
 const unit=key==='feed'?(state.feedMode==='G94'?'мм/мин':'мм/об'):(m.unit||'');
 return key==='feed'&&state.feedMode==='G94'?{min:1,max:1500,step:1,unit}:{min:bound?.[0]??m.min??1,max:bound?.[1]??m.max??1000,step:m.step??1,unit};
}
function exactField(key){
 selectedField=key;const current=nodes[key]?.display,title=fieldLabel[key]??fieldMeta[key]?.label??key;
 const form=el('form',null,{class:'dialog-stack'}),label=el('label',title+' '+(limits(key).unit||'')),input=el('input',null,{type:'text',inputmode:'decimal',value:state[key]??'',autocomplete:'off'});
 const msg=el('p','',{role:'alert'}), save=el('button','Применить',{type:'submit'});
 label.append(input);form.append(label,msg,save);
 form.onsubmit=e=>{e.preventDefault();const n=number(input.value);if(n===null&&input.value.trim()){msg.textContent='Введите число с точкой или запятой.';return}state[key]=n;renderFields();refresh(true);$('dialog').close();(nodes[key]?.display??current)?.focus()};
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
 const mid=key==='diameter'&&m.min===10&&m.max===180?90:(m.min+m.max)/2;
 for(const n of [m.min,mid,m.max]){scale.append(el('span',fmt(n,key)))}
 head.append(label,info(key,title),display);row.append(head,slider,scale);container.append(row);
 display.onclick=()=>exactField(key);
 function value(){const n=number(state[key]);const v=Math.min(m.max,Math.max(m.min,n??m.min));slider.value=String(v);slider.style.setProperty('--fill',(100*(v-m.min)/(m.max-m.min||1))+'%');display.textContent=fmt(n,key)+(m.unit?' '+m.unit:'');}
 slider.oninput=()=>{state[key]=Number(slider.value);value();refresh(true)};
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
 result=calculate(calcInput());
 if(Number.isFinite(state.profile.diameterMax)&&state.diameter>state.profile.diameterMax)result={...result,ok:false,errors:[...(result.errors??[]),'Диаметр выше подтверждённого предела профиля.'],cards:[]};
 const fallback=[{label:'Обороты S',unit:'об/мин'},{label:'Подача '+state.feedMode,unit:''},{label:'Результат',unit:''},{label:'Мин. подача',unit:'мм/мин'}];
 const presentation=result.cards?.length?result.cards.slice(0,4):fallback;
 $('results').replaceChildren(...presentation.map((x,i)=>{
  const card=el('section',null,{class:'result'+(i===0?' result-major':'')});const title=({0:state.mode==='G96'?'Скорость S':'Обороты S',1:op().id==='mill'?x.label:'Подача '+state.feedMode,3:x.unit==='мм/мин'?'Мин. подача':x.label})[i]??(x.label==='Съём по диаметру'?'Съём по Ø':x.label);
  const h=el('div',null,{class:'result-head'});h.append(el('span',title,{class:'result-title'}),info(i===0?'vc':i===1?'feed':i===2?'ap':'result',title),el('span',['⟳','▸','∅','»'][i],{'aria-hidden':'true',class:'result-glyph'}));
  card.append(h,el('strong',resultValue(x,i),{class:'result-value'}),el('span',x.unit??'',{class:'result-unit'}));return card;
 }));
 $('copy').disabled=!result.ok; const critical=(result.errors??[]), warnings=(result.warnings??[]);
 const baseline=!Number.isFinite(result.timeMinutes)&&tool().status==='package-verified'&&op().id==='turn-rough'&&state.mode==='G97'&&!critical.length&&warnings.length<=1;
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
 for(const x of result.cards)if(Number.isFinite(x.value))lines.push(x.label+': '+resultValue(x,0)+' '+x.unit);
 if(state.mode==='G96')lines.push('Указанный предел: '+state.rpmLimit+' об/мин');
 if(result.rpmCap!=null)lines.push('Учтённый предел: '+result.rpmCap+' об/мин');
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
 const x={...defaults,...fixedIds,...input,profile:{...defaultProfile,...input.profile}};
 Object.assign(state,x);renderSelectors();renderFields();refresh(true);
}
async function sync(){
 if(!db)return;
 [userTools,profiles]=await Promise.all([db.list('tools'),db.list('profiles')]);
 renderSelectors();
}
const screens=createScreens({el,dialog,number,copyInput,restore,sync,storageError,tool,material,operations,category,chooseTool,recognizeLabel,parseLabel,prepareOfflineOCR,
 get db(){return db},get profiles(){return profiles},get state(){return state},get result(){return result},defaultProfile,afterChange:()=>{renderSelectors();renderFields();refresh(true)}});
$('close-dialog').addEventListener('click',()=>$('dialog').close());
$('dialog').addEventListener('click',e=>{if(e.target===$('dialog'))$('dialog').close()});
$('tool').onchange=()=>chooseTool($('tool').value);
$('material').onchange=()=>{state.material=$('material').value;renderFields();refresh(true)};
$('operation').onchange=()=>{state.operation=$('operation').value; if(!op().css&&state.mode==='G96')state.mode='G97';const previous=state.feedMode;state.feedMode=op().id==='mill'?'G94':'G95';if(previous==='G94'&&state.feedMode==='G95')state.feed=op().family==='threading'?defaults.feed:null; if(tool().type!=='manual'&&tool().type!==category())state.tool='manual'; renderSelectors();renderFields();refresh(true)};
$('toggle-mode').onclick=()=>screens.modes();
$('copy').onclick=()=>void copy();$('saved').onclick=()=>void screens.saved().catch(storageError);$('settings').onclick=()=>void screens.settings().catch(storageError);
renderSelectors();renderFields();refresh();
void (async()=>{try{db=await openStorage();await sync();const previous=await db.get('settings','last');if(previous?.value)restore(previous.value);}catch(e){storageError(e)}})();
if('serviceWorker'in navigator)navigator.serviceWorker.register(new URL('../sw.js',import.meta.url),{updateViaCache:'none'}).catch(e=>console.warn('Офлайн-пакет:',e.message));
