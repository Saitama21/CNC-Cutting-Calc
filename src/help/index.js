import { operations, fieldMeta } from '../calculators/operations.js';

const SANDVIK='https://www.sandvik.coromant.com/en-gb/knowledge/machining-formulas-definitions';
const SIEMENS='https://support.industry.siemens.com/cs/attachments/48013055/PG_0710_en_en-US.pdf#page=102';
const HELP={
 diameter:['Диаметр D','Режущий диаметр, мм. Для вращающейся заготовки берите диаметр в точке резания; для вращающегося инструмента — рабочий режущий диаметр. Для шаровой или круглой фрезы он может отличаться от номинального.','Берите с чертежа, из замера или паспорта инструмента. На коробке сменной токарной пластины диаметр детали не указан.','При той же Vc больший D снижает расчётные обороты; меньший повышает. В G97 фактическая Vc при росте D, наоборот, увеличивается.','Не путайте диаметр с радиусом, наружный размер детали с размером отверстия или номинал фрезы с эффективным режущим диаметром.'],
 endDiameter:['Конечный диаметр','Диаметр в конце рассматриваемого участка, мм. По двум диаметрам получают радиальный съём при расточке или радиальный ход при торцевании и отрезании.','Берите с чертежа и из геометрии прохода, не с коробки.','При внутренних и наружных проходах знак различается. На торце при уменьшении D обороты G96 растут до установленного предела.','Нулевой D допустим только как конечная координата отдельных проходов к оси, но не как диаметр для деления в формуле оборотов.'],
 vc:['Скорость резания Vc','Линейная скорость кромки относительно детали, м/мин.','Ищите Vc для марки сплава, стружколома, материала и операции. Не переносите её между группами ISO без подтверждения.','Выше Vc — выше расчётные обороты и обычно выше температура кромки; ниже — меньше обороты, но слишком малая скорость для некоторых материалов может вызвать налипание и ухудшить поверхность.','В ShopTurn G96 задают м/мин и ограничение оборотов, G97 — об/мин. Не путайте Vc с Vf.'],
 effectiveVc:['Фактическая скорость резания','Окружная скорость на указанном диаметре: π × D × n / 1000, м/мин.','Это расчёт, а не отдельное значение с упаковки. Сравните его с Vc для выбранного материала и геометрии.','При постоянном n увеличивается с диаметром; после ограничения оборотов G96 фактическая Vc ниже заданной.','Не принимайте значение на одном диаметре за Vc на всём профиле.'],
 rpm:['Обороты шпинделя S','n = 1000 × Vc / (π × D), об/мин, если обороты рассчитывают по режущему диаметру и скорости.','Обороты не берутся непосредственно с коробки пластины: на ней ищут Vc. Допустимые пределы ищите в документации станка, патрона, закрепления и держателя приводного инструмента.','Больше n при фиксированном D означает выше Vc и, если задана подача за оборот, выше минутную подачу.','В ShopTurn для G97 указывают об/мин; не переносите допустимые обороты основного шпинделя на приводной.'],
 feed:['Подача F','В G95 задаётся в мм/об, в G94 — в мм/мин. Fn — продвижение за один оборот.','На коробке токарной или сверлильной пластины ищите Fn или f с единицей мм/об. Если дан диапазон, не считайте его минутной подачей.','При росте Fn толщина стружки и нагрузка обычно растут. При слишком малой подаче возможны трение и плохой стружколом; слишком большая может ухудшить чистоту и увеличить вибрацию.','Сверьте единицы поля F в ShopTurn; не применяйте свободную F к синхронному резьбонарезанию.'],
 fz:['Подача на зуб Fz','Продвижение фрезы за один эффективный зуб, мм/зуб.','Ищите fz у изготовителя для конкретных фрезы, сплава, материала и ширины зацепления.','При росте Fz растут Vf и, в общем случае, стружка и нагрузка на зуб; слишком малая величина может привести к трению, слишком большая — к вибрации или перегрузке.','Если ShopTurn ждёт G94 в мм/мин, вводите Vf = n × Z × Fz, а не число в мм/зуб.'],
 teeth:['Эффективные зубья Z','Количество эффективно режущих зубьев/кромок за оборот фрезы.','Смотрите паспорт собранной фрезы и расположение рабочих кромок. Не считайте запасные кромки сменной пластины.','При одинаковых n и Fz рост Z увеличивает Vf; если держать Vf, подача на зуб уменьшается.','Z — целое положительное число. Сравните с фактической сборкой, особенно у фрез с неравным шагом.'],
 ap:['Глубина резания Ap','В продольном точении это радиальный слой за проход. В расточке это радиальный прирост отверстия; при торцевании и фрезеровании Ap откладывают по оси инструмента/прохода согласно выбранной операции.','Сверяйте диапазон ap на упаковке для выбранного стружколома или в каталоге. Припуск определяет чертёж и измерение заготовки.','Рост Ap обычно увеличивает силу и требования к жёсткости. Слишком малая глубина может ухудшать дробление стружки при конкретном стружколоме.','Не удваивайте Ap для сверления, торцевания или канавки. В ShopTurn проверьте обозначения припуска и шага резания именно своего цикла.'],
 ae:['Радиальная ширина Ae','Ширина зацепления фрезы поперёк хода, мм. Это не осевая глубина Ap.','Смотрите данные для бокового прохода и пазов отдельно: допустимые Ae/D могут различаться для одной фрезы.','Выше Ae — больше дуга зацепления и нагрузка; ниже Ae — меньше зацепление и может уменьшаться толщина стружки.','В ShopTurn сверяйте шаг или перекрытие конкретного фрезерного цикла. Не вводите Ae в поле осевого припуска.'],
 preDiameter:['Диаметр предварительного отверстия','Перед рассверливанием или развёртыванием это измеренный диаметр существующего отверстия. Остаточный радиальный припуск = (D инструмента − D отверстия)/2.','Берите диаметр из замера; рекомендованный припуск ищите в технических данных конкретного инструмента.','Больший предварительный диаметр при том же инструменте уменьшает припуск и нагрузку; слишком малый или слишком большой припуск может ухудшить точность и поверхность.','Начальное отверстие должно быть меньше режущего диаметра. Не применяйте эту формулу при сверлении сплошного материала.'],
 width:['Ширина канавки','Ширина рабочей режущей кромки в мм. Для обычной радиальной канавки измеряется вдоль оси детали, для торцевой — в радиальном направлении.','Сверяйте ширину пластины по маркировке/каталогу и нужную ширину канавки по чертежу. Они не всегда равны.','Более широкая кромка при одном врезании обычно даёт большую нагрузку; промежуточные проходы зависят от геометрии инструмента.','Не приравнивайте ширину инструмента к глубине или общему ходу. Для торцевой канавки дополнительно проверяют диапазон доступных диаметров державки.'],
 length:['Длина резания L','Рабочий ход в мм. Для постоянной минутной подачи время в минутах T = L / Vf.','Берётся из чертежа и положения начала/конца прохода, не с упаковки.','Рост L увеличивает время; ускорения, отводы, выдержки и возвраты не входят в это время.','При G96 с меняющимся D подача в мм/мин тоже может меняться: не используйте начальное значение Vf для всего переменного участка.'],
 pitch:['Шаг резьбы P','Осевое расстояние между соседними витками, мм. Ход за оборот = P × число заходов.','Берите из чертежа. У пластины для резьбы проверяйте допустимый шаг и профиль, у метчика — его маркировку и паспорт.','При фиксированных n и числе заходов больший P увеличивает синхронную минутную подачу.','ShopTurn нужен шаг и число заходов по циклу. Не заменяйте ход многозаходной резьбы шагом одного витка.'],
 starts:['Число заходов','Число независимых винтовых линий. Для одноходовой резьбы это 1.','Берите с чертежа или маркировки специального метчика; не путайте с числом режущих зубьев.','При одинаковом шаге рост числа заходов увеличивает осевое продвижение за оборот и минутную подачу.','Вводите число заходов в параметрах синхронного цикла; не назначайте отдельную произвольную подачу.'],
 threadLead:['Ход резьбы','Осевое продвижение одного и того же захода за оборот: шаг × число заходов.','Ход получают по чертежу; у обычного одноходового метчика он равен шагу.','При увеличении хода возрастает синхронная минутная подача при тех же оборотах.','Не путайте соседние витки и продвижение одного захода.'],
 vf:['Минутная подача Vf','Перемещение за минуту. Для точения и сверления Vf = n × Fn; для фрезерования Vf = n × Z × Fz; для резьбы это n × ход.','Обычно рассчитывают из значения на оборот или на зуб; проверяйте единицы поставщика.','При увеличении Vf рабочий ход обычно занимает меньше времени, но при неизменных оборотах это означает большую подачу на оборот/зуб и меняет нагрузку.','Вводите в поле для мм/мин только при соответствующем режиме или цикле. Не путайте с мм/об.'],
 deltaDiameter:['Изменение диаметра ΔD','При продольном наружном точении диаметр уменьшается на 2 × Ap. При расточке диаметр увеличивается на 2 × Ap.','На упаковке ap обычно не является съёмом по диаметру.','При увеличении радиального припуска на 1 мм диаметральное отличие составляет 2 мм.','Не применяйте это к торцу, сверлению и ширине канавки. Диаметральное программирование X не переводит Ap в диаметральную глубину.'],
 travel:['Радиальный ход','Перемещение по радиусу между заданными диаметрами, мм. Для уменьшения диаметра ход равен (Dнач − Dкон)/2; это не осевой припуск.','Берите диаметры с чертежа. При отрезании остаток связан с конечным диаметром.','Меньший конечный диаметр увеличивает радиальный ход. В G96 обороты при этом доходят до ограничения.','Не передавайте радиальный ход в поле диаметральной координаты X без проверки цикла.'],
 rpmLimit:['Ограничение оборотов G96','Максимум для текущей операции, об/мин. Если известны несколько подтверждённых пределов, применяется меньший.','Смотрите паспорта шпинделя, патрона, оснастки и ограничения конкретного закрепления; не берите предел с коробки пластины.','Меньший предел включается раньше при приближении к оси; больший не означает, что оснастка допускает такие обороты.','В ShopTurn задайте предел и проверьте закрепление. Не принимайте отсутствие данных за разрешение 4000 об/мин.'],
 result:['Как читать расчёт','Показанные числа являются расчётом, а не подтверждённым режимом на станке.','Диапазоны изготовителя зависят от конкретного инструмента, материала и операции.','Изменение режима влияет на нагрузку, стружку, вибрацию, стойкость и поверхность; расчёт не предсказывает их с гарантией.','Перед вводом проверьте размеры, шпиндель, единицы, инструмент, вылет, закрепление и допуски.']
};
HELP.rpmInput=HELP.rpm;
HELP.time=HELP.length;
const H='http://www.w3.org/2000/svg';
const pos=x=>Number.isFinite(x)&&x>0;
const fmt=new Intl.NumberFormat('ru',{maximumFractionDigits:3});
const val=(x)=>Number.isFinite(x)?fmt.format(x):'—';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function helpModel(key,input={},trial){
 const op=operations.find(x=>x.id===input.operation)??operations[0];
 const field=({rpm:'diameter',effectiveVc:'diameter',deltaDiameter:'ap',travel:'endDiameter',vf:op.family==='milling'?'fz':op.family==='threading'?'pitch':'feed',threadLead:'pitch',time:'length',result:'diameter'})[key]??key;
 const fallback=({diameter:32,endDiameter:16,vc:75,feed:.1,ap:.3,ae:2,width:3,teeth:4,fz:.03,pitch:1.5,starts:1,length:20,rpmLimit:2000,rpmInput:500,preDiameter:20})[field]??1;
 const initial=Number.isFinite(input[field]) ? input[field] : fallback;
 const p={...input,[field]:Number.isFinite(trial)?trial:initial}, d=p.diameter, speed=p.vc;
 const profile=p.profile??{};
 const machineCaps=op.spindle==='live'?[profile.liveRpm,profile.liveHoldingRpm]:[profile.mainRpm,profile.holdingRpm,profile.chuckRpm];
 const caps=[...machineCaps,profile.userRpm,p.mode==='G96'?p.rpmLimit:null].filter(pos);
 const cap=caps.length?Math.min(...caps):null, theoretical=pos(d)&&pos(speed)?speed*1000/(Math.PI*d):null;
 const n=p.mode!=='G96'&&pos(p.rpmInput)?p.rpmInput:theoretical;
 const shown=Number.isFinite(n)&&pos(cap)?Math.min(n,cap):n;
 const lead=pos(p.pitch)&&pos(p.starts)?p.pitch*p.starts:null;
 const vf=op.family==='threading'?(pos(shown)&&pos(lead)?shown*lead:null):op.family==='milling'?(pos(p.fz)&&pos(p.teeth)&&pos(shown)?shown*p.teeth*p.fz:null):pos(p.feed)?(p.feedMode==='G94'?p.feed:pos(shown)?shown*p.feed:null):null;
 const turning=op.family==='turning'||op.family==='boring';
 return {op,field,p,initial,cap,theoretical,n:shown,vf,lead,delta:turning&&pos(p.ap)?p.ap*2:null,effective:pos(d)&&pos(shown)?Math.PI*d*shown/1000:null};
}
const isRadial=(o)=>['facing','parting','groove-external','groove-internal'].includes(o.id);
function diagram(s,key,m){
 const {p,op}=m, bg='#2e343a', stock='#84919e', line='#dce4e9', acc='#ffc420', faint='#a6b2bd';
 const shape=(tag,attrs,txt)=>{const e=document.createElementNS(H,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(txt)e.textContent=txt;s.append(e)};
 const path=(d,color=line,extra={})=>shape('path',{d,stroke:color,'stroke-width':2,fill:'none','stroke-linejoin':'round','stroke-linecap':'round',...extra});
 const rect=(x,y,w,h,fill)=>shape('rect',{x,y,width:w,height:h,fill});
 const circle=(cx,cy,r,stroke=line,fill='none')=>shape('circle',{cx,cy,r,stroke,'stroke-width':2,fill});
 const t=(x,y,label,color=line,size=13)=>shape('text',{x,y,fill:color,'font-size':size},label);
 const dim=(x,y,a,b,color=acc)=>{path('M '+x+' '+y+' L '+a+' '+b,color); const q=Math.atan2(b-y,a-x), dx=5*Math.cos(q),dy=5*Math.sin(q);for(const [i,j,k] of [[x,y,1],[a,b,-1]])path('M '+(i+k*dx-dy)+' '+(j+k*dy+dx)+' L '+i+' '+j+' L '+(i+k*dx+dy)+' '+(j+k*dy-dx),color)};
 const section=(x,y,w,h)=>rect(x,y,w,h,stock);
 const axis=(x,y,a,b)=>path(`M ${x} ${y} L ${a} ${b}`,faint,{'stroke-dasharray':'4 4'});
 const cutter=(x,y)=>path(`M ${x} ${y} l 24 -10 v 20 z`,acc,{fill:acc});
 const arrow=(x,y,a,b)=>{path(`M ${x} ${y} L ${a} ${b}`,acc);const q=Math.atan2(b-y,a-x),vx=6*Math.cos(q),vy=6*Math.sin(q);path(`M ${a-vx-vy} ${b-vy+vx} L ${a} ${b} L ${a-vx+vy} ${b-vy-vx}`,acc)};
 const scale=(n,g=1)=>clamp((Number(n)||0)*g,4,72);
 shape('rect',{width:360,height:169,rx:12,fill:bg});
 let footer='';
 if(['diameter','rpm','rpmLimit','effectiveVc','vc','rpmInput'].includes(key)){
  const D=pos(p.diameter)?p.diameter:32,r=clamp(15+D*.46,17,44),cx=63,cy=68;
  circle(cx,cy,r);dim(cx-r,cy,cx+r,cy);t(22,128,'D = '+val(p.diameter)+' мм');
  if(key==='vc'){arrow(cx,cy-r,cx+clamp((p.vc||75)*.54,15,78),cy-r);t(115,31,'Vc');}
  const diameterMax=Math.max(D*2,40),dMin=Math.max(1,diameterMax*.10),top=Math.max(1,(p.vc||75)*1000/(Math.PI*dMin));
  const gx=157,gy=104,gw=177,gh=68,x=v=>gx+(v-dMin)/(diameterMax-dMin)*gw,y=n=>gy-n/top*gh;
  path(`M ${gx} 33 V ${gy} H 337`);t(150,27,'n');t(339,108,'D');
  const valueAt=d=>(p.vc||75)*1000/(Math.PI*d);
  for(const capped of [false,true]){
   if(capped&&(!pos(m.cap)||p.mode!=='G96'))continue;
   const points=Array.from({length:31},(_,i)=>{const d=dMin+(diameterMax-dMin)*i/30;return [x(d),y(capped?Math.min(valueAt(d),m.cap):valueAt(d))].join(',')});
   path('M '+points.join(' L '),capped?acc:faint,capped?{}:{'stroke-dasharray':'4 4'});
  }
  circle(x(D),y(valueAt(D)),4,acc,acc);
  t(158,128,p.mode==='G96'?'G96 · предел '+val(m.cap):'Обратная зависимость при постоянной Vc',line,11);
  footer=key==='effectiveVc'?'Расчётная Vc: '+val(m.effective)+' м/мин':'Теоретические: '+val(m.theoretical)+' об/мин';
 } else if(op.family==='threading'||['pitch','starts','threadLead'].includes(key)){
  let gap=clamp((p.pitch||1.5)*20,17,42), z=clamp(p.starts||1,1,8);
  const units=Math.min(7,Math.floor(249/gap));
  section(33,58,284,47);axis(20,104,331,104);
  for(let i=0;i<=units;i++){const x=45+i*gap;path(`M ${x-8} 58 L ${x} 43 L ${x+8} 58`,i===0||i===z?acc:line);}
  if(op.id!=='thread-external')t(41,98,op.id==='tap'?'Метчик · осевой ход':'Внутренняя резьба · профиль развёрнут');
  dim(45,36,45+gap,36);t(51+gap,36,'P');
  dim(45,121,45+gap*Math.min(z,units),121);t(151,138,z>units?'Ход (не весь показан)':'Ход одного захода');
  footer='P '+val(p.pitch)+' мм × '+val(p.starts)+' = '+val(m.lead)+' мм/об';
 } else if(op.family==='milling'||['fz','teeth','ae'].includes(key)){
  const teeth=clamp(Math.round(p.teeth||4),1,12),cx=121,cy=63,r=30,engage=clamp(scale(p.ae,10),5,55),move=scale(p.fz,440);
  section(36,93-engage,170,45);circle(cx,cy,r,line,bg);
  for(let i=0;i<teeth;i++){const a=i*2*Math.PI/teeth;path(`M ${cx+r*.75*Math.cos(a)} ${cy+r*.75*Math.sin(a)} L ${cx+r*Math.cos(a)} ${cy+r*Math.sin(a)}`,acc,{ 'stroke-width':3 });}
  if(key==='ap'){section(231,55,98,63);rect(239,37,25,45+scale(p.ap,10),acc);dim(271,55,271,55+scale(p.ap,10));t(280,76,'Ap');}
  else {dim(216,93-engage,216,93);t(228,72,'Ae');}
  arrow(42,135,42+move,135);t(51+move,139,'продвижение на зуб');
  footer='Z '+val(p.teeth)+' × Fz '+val(p.fz)+' мм/зуб → Vf '+val(m.vf);
 } else if(op.family==='drilling'){
  const w=clamp(scale(p.diameter,1.8),14,65),l=clamp(scale(p.length,3),15,65);
  section(31,30,250,92);if((op.id==='ream'||op.id==='drill-enlarge')&&pos(p.preDiameter)&&pos(p.diameter)&&p.preDiameter<p.diameter){const stockWidth=w/2*p.preDiameter/p.diameter;rect(31,76-stockWidth/2,250,stockWidth,bg);}
  rect(31,76-w/4,l,w/2,bg);
  axis(17,76,322,76);path(`M 15 ${76-w/4} H ${32+l} l 12 ${w/4} l -12 ${w/4} H 15`,acc,{fill:bg});dim(82,76-w/4,82,76+w/4);
  arrow(30,134,30+l,134);t(40+l,138,'L вдоль оси');
  t(179,63,'Диаметр сверла',line,12);footer='D '+val(p.diameter)+' мм · L '+val(p.length)+' мм · Vf '+val(m.vf);
 } else if(op.family==='boring'){
  const radial=scale(key==='endDiameter'&&pos(p.endDiameter)&&p.endDiameter>p.diameter?(p.endDiameter-p.diameter)/2:p.ap,23),half=clamp(scale(p.diameter,.52),9,41);
  section(36,29,215,96);rect(36,77-half/2-radial/3,215,half+radial*2/3,bg);
  axis(25,77,275,77);path(`M 42 ${77-half/2} H 251`,faint,{'stroke-dasharray':'4 3'});
  dim(218,77-half/2,218,77-half/2-radial/3);t(225,77-half/2-3,'Ap');
  cutter(145,77-half/2-radial/3);arrow(160,110,208,110);t(215,112,'Z');
  footer='Расточка · Ap = (Dкон − Dнач) / 2';
 } else if(isRadial(op)||op.id==='groove-face'){
  const infeed=key==='feed'?scale((p.feedMode==='G94'?p.feed*.001:p.feed),230):scale(p.ap,48), width=clamp(scale(p.width,7),12,52);
  section(48,53,243,66);axis(22,86,323,86);
  if(op.id==='facing'||op.id==='groove-face'){
   const x=291-infeed/3;
   path(`M ${x} 53 V 119`,acc);
   if(op.id==='groove-face'){rect(x-width/4,59,width/4,14,bg);arrow(322,65,x,65);dim(x-9,59,x-9,73);t(x-38,78,'шир.');}
   else {const end=Number.isFinite(p.endDiameter)&&pos(p.diameter)?clamp(86-33*p.endDiameter/p.diameter,53,86):86;arrow(x+14,44,x+14,end);dim(x,131,291,131);t(x-32,143,'Ap осевая');}
  }else if(op.id==='groove-internal'){
   rect(48,73,243,26,bg);rect(147,73-infeed/3,width,infeed/3,bg);arrow(147+width/2,85,147+width/2,73-infeed/3);dim(147,113,147+width,113);
  }else{
   const end=op.id==='parting'&&Number.isFinite(p.endDiameter)&&pos(p.diameter)?clamp(86-33*p.endDiameter/p.diameter,53,86):53+infeed/3;
   rect(147,53,width,end-53,bg);rect(147,172-end,width,end-53,bg);arrow(147+width/2,40,147+width/2,end);dim(147,39,147+width,39);
  }
  footer=op.id==='facing'?'Торцевание · подача поперёк оси':op.id==='parting'?'Отрезание · остаток у оси отдельно':'Канавка · ширина кромки и направление врезания';
 } else {
  const radial=scale(p.ap,35)/2, step=scale(p.feedMode==='G94'?p.feed*.003:p.feed,300);
  section(36,40,220,82);rect(132,40,124,radial,bg);rect(132,122-radial,124,radial,bg);
  axis(17,81,317,81);path('M 132 40 H 256 M 132 122 H 256',faint,{'stroke-dasharray':'4 3'});
  dim(276,40,276,40+radial);t(283,55,'Ap');
  cutter(150,40+radial);arrow(140,136,140+step,136);t(151+step,140,p.feedMode==='G94'?'Vf':'Fn за оборот');
  footer='Продольное точение · ΔD = '+val(m.delta)+' мм';
 }
 t(16,157,footer,'#fff',13);
}
export function helpContent(key,input){
 const spec=HELP[key]??HELP.result, frag=document.createDocumentFragment(),m=helpModel(key,input);
 const element=(tag,str)=>{const x=document.createElement(tag);if(str)x.textContent=str;return x};
 const captions=['Что означает','Где искать','Что изменится','Что проверить в ShopTurn'];
 spec.slice(1).forEach((v,i)=>{const p=element('p');p.append(element('strong',captions[i]+'. '),document.createTextNode(v));frag.append(p)});
 const label=element('label','Учебный пример: '+(fieldMeta[m.field]?.label??'предел оборотов')+' ');
 const slider=element('input');slider.type='range';
 const base=(m.field==='preDiameter'?{min:1,max:200,step:.1,unit:'мм'}:fieldMeta[m.field])??{min:1,max:4000,step:1,unit:'об/мин'};
 slider.min=String(Math.min(m.initial,base.min)); slider.max=String(Math.max(m.initial,base.max));
 slider.step=String(base.step);slider.value=String(m.initial);
 const unit=m.field==='feed'&&input.feedMode==='G94'?'мм/мин':base.unit;
 label.append(slider);const out=element('output');out.setAttribute('aria-live','polite');label.append(out);frag.append(label);
 const svg=document.createElementNS(H,'svg');svg.setAttribute('viewBox','0 0 360 169');svg.setAttribute('role','img');svg.setAttribute('aria-label',m.op.label+' — '+spec[0]);svg.style.width='100%';frag.append(svg);
 function draw(trial){const x=helpModel(key,input,trial);svg.replaceChildren();diagram(svg,key,x);out.textContent=val(x.p[x.field])+(unit?' '+unit:'');}
 slider.addEventListener('input',()=>draw(Number(slider.value)));draw();
 frag.append(element('p','Схема условная, не в масштабе. Изменение учебного примера не переносится в калькулятор.'));
 const links=element('p','Источники: ');for(const [name,href] of [['Sandvik Coromant',SANDVIK],['Siemens SINUMERIK 828D',SIEMENS]]){const a=element('a',name);a.href=href;a.target='_blank';a.rel='noopener noreferrer';links.append(a,document.createTextNode(' '));}frag.append(links);
 return {title:spec[0],content:frag};
}
