import { materials, tools } from '../../data/catalog.js';
import { holderCatalog as holders } from '../../data/holders.js';
import { describeTool, searchTools } from '../../data/selector.js';

const pageSize=40;
const shapeNames={T:'Треугольник',C:'Ромб 80°',D:'Ромб 55°',V:'Ромб 35°',W:'Тригон',S:'Квадрат',R:'Круг',N:'Форма N',H:'Шестиугольник',O:'Восьмиугольник',P:'Пятиугольник',A:'Параллелограмм (A)',B:'Параллелограмм (B)',K:'Параллелограмм (K)',L:'Прямоугольник',E:'Ромб (E)',M:'Ромб (M)'};
const categories={turning:'Точение',drilling:'Сверление',grooving:'Канавки / отрезание',milling:'Фрезерование',threading:'Резьба'};
const manualId='manual';

export function createToolSelector(ctx) {
 const {el,dialog}=ctx;
 const button=(label,go,a={})=>{const b=el('button',label,{type:'button',...a});b.onclick=go;return b};
 const field=(host,name,label,items,labelFor=x=>x)=>{
  const row=el('label',label), select=el('select',null,{name});
  select.append(el('option','Все',{value:''}),...items.map(x=>el('option',labelFor(x),{value:typeof x==='object'?x.id:x})));
  row.append(select);host.append(row);return select;
 };
 const values=(list,key)=>[...new Set(list.map(t=>describeTool(t)[key]).filter(x=>typeof x==='string'&&x.trim()))].sort((a,b)=>a.localeCompare(b,'ru'));
 const emptyFilters={query:'',manufacturer:'',grade:'',shape:'',chipbreaker:'',material:'',operation:'',holder:''};

 async function open(opts={}){
  const {mode='select',tab='all',filters=emptyFilters,back=null}=opts;
  const p=el('div',null,{class:'dialog-stack tool-picker'}),nav=el('div',null,{class:'dialog-actions'});
  const profile=await ctx.loadToolsState();
  const favorites=new Set([...profile.favorite,...ctx.getPersonal().filter(x=>x.favorite).map(x=>x.id)]), recent=new Map(profile.recent.map((id,i)=>[id,i]));
  const personal=ctx.getPersonal(), all=[...personal,...tools].filter((item,i,arr)=>arr.findIndex(x=>x.id===item.id)===i),
   active={...filters};
  const table={all:'Общая база',personal:'Мой инструмент',recent:'Недавние',favorite:'Избранное'};
  for(const [id,label] of Object.entries(table))nav.append(button(label,()=>open({...opts,tab:id,filters:{...active}}),{'aria-pressed':String(tab===id)}));
  p.append(nav);
  const actions=el('div',null,{class:'dialog-actions'});
  if(mode==='select')actions.append(button('Ручной режим',()=>ctx.choose(manualId)));
  actions.append(button(tab==='personal'?'Управление моей базой':'Добавить свой инструмент',()=>ctx.showPersonal(()=>open({...opts,filters:{...active}}))));
  if(back)actions.append(button('Назад',back));
  p.append(actions);
  const row=el('label','Маркировка, производитель или сплав');
  const q=el('input',null,{type:'search',placeholder:'Например TNMG 160404 GF',name:'tool-query',autocomplete:'off'});
  q.value=active.query??''; row.append(q);p.append(row);
  const extra=el('details');extra.append(el('summary','Фильтры'));
  const grid=el('div',null,{class:'tool-filters'});extra.append(grid);
  const controls={
   manufacturer:field(grid,'manufacturer','Производитель',values(all,'manufacturer')),
   grade:field(grid,'grade','Сплав',values(all,'grade')),
   shape:field(grid,'shape','Форма',values(all,'shape'),x=>shapeNames[x]??x),
   chipbreaker:field(grid,'chipbreaker','Стружколом',values(all,'chipbreaker')),
   material:field(grid,'material','Материал обработки',materials,x=>x.label),
   operation:field(grid,'operation','Операция',ctx.operations,x=>x.label),
   holder:field(grid,'holder','Совместимая державка',holders,x=>x.label)
  };
  const reset=button('Сбросить фильтры',()=>{q.value='';Object.values(controls).forEach(c=>{c.value=''});apply()});
  extra.append(reset);p.append(extra);
  const count=el('p',null,{role:'status'}), err=el('p',null,{role:'alert',hidden:''}), list=el('ul',null,{class:'tool-results'}), more=button('Показать ещё',()=>{offset+=pageSize;draw()});
  p.append(err,count,list,more);
  let offset=pageSize;
  function apply(){active.query=q.value;for(const [k,c] of Object.entries(controls))active[k]=c.value;offset=pageSize;draw()}
  async function mark(id,control){
   const next=new Set(favorites);next.has(id)?next.delete(id):next.add(id);
   try{await ctx.saveFavorites([...next],id,next.has(id));favorites.clear();next.forEach(x=>favorites.add(x));if(tab==='favorite'){draw();q.focus()}else{control.textContent=favorites.has(id)?'★':'☆'; control.setAttribute('aria-pressed',String(favorites.has(id)))}}
   catch(e){err.hidden=false;err.textContent=e.message||'Не удалось сохранить избранное.';}
  }
  function draw(){
   const subset=tab==='personal'?personal:tab==='recent'?all.filter(t=>recent.has(t.id)).sort((a,b)=>recent.get(a.id)-recent.get(b.id)):tab==='favorite'?all.filter(t=>favorites.has(t.id)):tools;
   const results=searchTools(subset,active);
   count.textContent=results.length?'Найдено: '+results.length+' · показано '+Math.min(offset,results.length):'Совпадений нет. Измените поиск или фильтры.';
   list.replaceChildren(...results.slice(0,offset).map(t=>{
    const li=el('li'), desc=el('div'), main=button(t.label,()=>mode==='select'&&ctx.canSelect(t)?ctx.choose(t.id):ctx.details(t,personal.some(x=>x.id===t.id),()=>open({...opts,tab,filters:{...active}})),{class:'tool-hit'});
    if(ctx.selected()===t.id)main.setAttribute('aria-current','true');desc.append(main);
    desc.append(el('small',[t.manufacturer||'Производитель не указан',categories[t.type]??'Личная оснастка',mode==='select'&&!ctx.canSelect(t)?'Другая операция или оснастка':null].filter(Boolean).join(' · ')));
    const fav=button(favorites.has(t.id)?'★':'☆',()=>mark(t.id,fav),{'aria-label':'Избранное: '+t.label,'aria-pressed':String(favorites.has(t.id)),class:'tool-fav'});
    const info=button('ⓘ',()=>ctx.details(t,personal.some(x=>x.id===t.id),()=>open({...opts,tab,filters:{...active}})),{'aria-label':'Карточка: '+t.label,class:'tool-fav'});
    li.append(desc,info,fav);return li;
   }));
   more.hidden=results.length<=offset;
  }
  q.oninput=apply;
  for(const [k,c] of Object.entries(controls)){c.value=active[k]??'';c.onchange=apply}
  if(Object.keys(controls).some(k=>active[k]))extra.open=true;
  apply();dialog('Выбор инструмента',p);
 }
 return {open};
}
