const help={
 diameter:['Диаметр D','Для точения это текущий диаметр резания; для сверления и фрезерования — режущий диаметр инструмента.','При неизменной Vc больший диаметр уменьшает расчётные обороты. В ShopTurn вводите фактический режущий диаметр, не радиус.'],
 endDiameter:['Конечный диаметр','В G96 это конечный диаметр участка, по которому меняются обороты.','На торцевании по мере приближения к центру обороты растут до ограничения. Не подставляйте ноль в формулу среднего оборота.'],
 vc:['Скорость резания Vc','Окружная скорость режущей кромки, м/мин. Ищите Vc для конкретных сплава, стружколома и группы материала.','Рост Vc увеличивает расчётные обороты. В G96 вводят м/мин и предел оборотов, в G97 — об/мин.'],
 feed:['Подача F','В G95 задаётся в мм/об; в G94 — в мм/мин. На упаковке точения обычно Fn, а не минутная подача.','Увеличение подачи увеличивает перемещение за оборот; сверяйте допустимый диапазон и условия резания.'],
 ap:['Глубина Ap','В продольном наружном точении это радиальный слой: Ap = (Dнач − Dкон) / 2. В расточке знак обратный. Для торцевания это осевой съём.','Не переносите формулу 2 × Ap на сверление или торцевание.'],
 fz:['Подача на зуб Fz','Расстояние на один эффективный зуб. Минутная подача: n × Z × Fz.','Не путайте число эффективных зубьев с числом запасных кромок пластины.'],
 teeth:['Эффективные зубья Z','Число режущих зубьев, определяющих подачу за оборот фрезы.','Число должно быть целым; сверяйте геометрию сборки инструмента.'],
 pitch:['Шаг резьбы','Осевое расстояние между соседними витками в мм. Ход за оборот = шаг × число заходов.','У многозаходной резьбы подача синхронизируется по ходу, не по одному шагу.'],
 starts:['Число заходов','Число независимых винтовых линий. Для обычной одноходовой резьбы — 1.','Сверяйте чертёж и требования цикла.'],
 length:['Длина резания','Длина рабочего хода. При постоянной минутной подаче время T = L/Vf.','Ускорения, быстрые перемещения и выдержки не учтены.'],
 rpmLimit:['Ограничение G96','Максимальное число оборотов для текущей операции. Не превышайте наименьший из подтверждённых пределов машины, патрона и закрепления.','Отсутствие данных о закреплении не означает, что разрешены 4000 об/мин.'],
 result:['Как читать расчёт','Показанные числа являются расчётом, а не проверенным режимом.','Перепроверьте инструмент, вылет, закрепление и ограничения станка перед ручным вводом.']
};
const H='http://www.w3.org/2000/svg';
export function helpContent(key,input){
 const spec=help[key]??help.result, frag=document.createDocumentFragment();
 for(const text of spec.slice(1)){const p=document.createElement('p');p.textContent=text;frag.append(p);}
 const op=String(input.operation||'');
 const operationHint={
   'boring':'На расточке диаметр увеличивается; проверьте геометрию отверстия и минимальный диаметр державки.',
   'facing':'При торцевании ход идёт по радиусу, осевой съём не равен изменению диаметра.',
   'parting':'При отрезании движение радиальное; контролируйте остаток и закрепление детали.',
   'mill':'Обороты относятся к приводному инструменту, а не к основному шпинделю.',
   'tap':'Ход резьбы синхронизирует подачу, подача на зуб здесь не используется.'
 }[op] ?? (op.includes('drill')?'Сверление идёт вдоль оси; режущий диаметр задаёт скорость, длина задаёт время.':null);
 if(operationHint){const p=document.createElement('p');p.textContent=operationHint;frag.append(p)}
 const label=document.createElement('label');label.textContent='Изменить масштаб примера ';
 const slider=document.createElement('input');slider.type='range';slider.min='25';slider.max='175';slider.value='100';label.append(slider);frag.append(label);
 const s=document.createElementNS(H,'svg'); s.setAttribute('viewBox','0 0 360 154');s.setAttribute('role','img');s.setAttribute('aria-label','Схема параметра: '+spec[0]);s.style.width='100%';frag.append(s);
 function shape(tag,attrs,txt){const x=document.createElementNS(H,tag);Object.entries(attrs).forEach(([k,v])=>x.setAttribute(k,v));if(txt)x.textContent=txt;s.append(x)}
 function draw(){s.replaceChildren(); const k=Number(slider.value)/100, a=Number(input[key]??input.diameter??0)*k;
  shape('rect',{width:360,height:154,rx:12,fill:'#2e343a'});
  const center=110,r=Math.max(12,Math.min(58,28*k));
  if(key==='diameter'||key==='endDiameter'||key==='vc'||key==='rpmLimit'){
   shape('circle',{cx:center,cy:72,r,fill:'none',stroke:'#ffc420','stroke-width':3});
   shape('path',{d:'M '+(center-r)+' 72 h '+2*r,stroke:'#fff','stroke-width':2});
  } else{
   const displacement=38*k;
   shape('path',{d:'M 29 40 H 218 V 110 H 29 Z M 29 '+(48+displacement/3)+' H 218',fill:'none',stroke:'#d1d7dc','stroke-width':2});
   shape('path',{d:'M 45 77 H '+(45+displacement)+' l -8 -6 m 8 6 l -8 6',stroke:'#ffc420','stroke-width':4,fill:'none'});
   shape('path',{d:'M 232 69 L 266 100 L 218 112 Z',fill:'#ffc420'});
  }
  shape('text',{x:24,y:143,fill:'white','font-size':15},spec[0]+': '+new Intl.NumberFormat('ru',{maximumFractionDigits:3}).format(a));
 }
 slider.addEventListener('input',draw);draw();return {title:spec[0],content:frag};
}
