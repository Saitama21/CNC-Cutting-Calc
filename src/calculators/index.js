import {operations,fieldMeta,defaults} from "./operations.js";
import {rpmFor,vcFor,externalDepth,internalDepth,diameterChange,threadLead,radialTime} from "./geometry.js";
import {families,estimateTime} from "./families.js";
export {operations,fieldMeta,defaults,rpmFor,vcFor,externalDepth,internalDepth,diameterChange,threadLead,radialTime};
const numeric = raw => {
  if(typeof raw==="number")return Number.isFinite(raw)?raw:NaN;
  if(typeof raw!=="string"||!/^\+?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(raw.trim()))return NaN;
  const v=Number(raw.trim().replace(",","."));
  return Number.isFinite(v)?v:NaN;
};
const absent = raw => raw===null||raw===undefined||(typeof raw==="string"&&!raw.trim());
const card=(label,value,unit)=>({label,value,unit});
const capLabels = {mainRpm:"основной шпиндель",liveRpm:"приводной инструмент",holdingRpm:"закрепление",chuckRpm:"патрон",userRpm:"пользовательский предел",rpmLimit:"введённое ограничение"};
const derivedApFamily = op => op?.family==="turning"||op?.family==="boring";
const usesEndDiameter = op => derivedApFamily(op)||op?.id==="facing"||op?.id==="parting";
const diameterLimit = (profile,op,spindle) => profile?.operationMaxDiameters?.[op.id] ??
  (spindle==="live"?profile?.maxLiveToolDiameter:profile?.maxWorkpieceDiameter) ?? profile?.diameterMax;

// Geometry is independent of spindle mode, feed, and tool-range warnings.
export function resolveEndDiameter(input={}) {
  const {operation,diameter:rawDiameter,endDiameter:rawEnd,profile,spindle}=input;
  const op=operations.find(x=>x.id===operation);
  const manual={endDiameter:null,ap:null,error:null};
  if(!usesEndDiameter(op)||absent(rawEnd))return manual;
  const diameter=numeric(rawDiameter), endDiameter=numeric(rawEnd);
  const invalid=error=>({...manual,error});
  if(!Number.isFinite(endDiameter)||endDiameter<0)return invalid("Конечный диаметр: нужно неотрицательное число.");
  if(!Number.isFinite(diameter)||diameter<=0)return invalid("Сначала укажите положительный начальный диаметр.");
  const ap=op.family==="turning"?externalDepth(diameter,endDiameter):op.family==="boring"?internalDepth(diameter,endDiameter):null;
  if(op.family==="turning"&&(endDiameter<=0||ap<=0))return invalid("При наружном точении конечный диаметр должен быть положительным и меньше начального.");
  if(op.family==="boring"&&ap<=0)return invalid("При расточке конечный диаметр должен быть больше начального.");
  if(!derivedApFamily(op)&&endDiameter>=diameter)return invalid("Конечный диаметр должен быть меньше начального.");
  const max=numeric(diameterLimit(profile,op,spindle??op.spindle));
  if(max>0&&endDiameter>max)return invalid("Конечный диаметр больше заданного предела профиля.");
  return {endDiameter,ap,error:null};
}
export function calculate(input={}) {
  const q={...defaults,...input}; const warnings=[],errors=[],cards=[];
  const fail=()=>({ok:false,errors,warnings,cards});
  const op=operations.find(x=>x.id===q.operation);
  if(!op){errors.push("Неизвестная операция.");return fail();}
  const spindle=q.spindle??op.spindle;
  if(!["main","live"].includes(spindle))errors.push("Неизвестный шпиндель.");
  if((op.family==="turning"||op.family==="boring"||op.family==="facing"||op.family==="grooving"||op.id.startsWith("thread-"))&&spindle!=="main")errors.push("Для этой операции выбери основной шпиндель.");
  if(op.family==="milling"&&spindle!=="live")errors.push("Для фрезерования выбери профиль приводного инструмента.");
  if(q.mode!=="G96"&&q.mode!=="G97")errors.push("Неизвестный режим оборотов.");
  if(q.mode==="G96"&&!op.css)errors.push("Для этой операции доступны только постоянные обороты (G97).");
  if(!["G94","G95"].includes(q.feedMode))errors.push("Неизвестный режим подачи.");
  if(q.mode==="G96"&&q.feedMode!=="G95")errors.push("На SINUMERIK обычный G96 включает G95. Для постоянной минутной подачи выбери G97/G94.");
  if(op.family==="threading"&&q.feedMode!=="G95")errors.push("Резьба требует синхронизации по ходу резьбы, а не произвольной минутной подачи.");
  const synchronized=op.family==="threading", milling=op.family==="milling";
  let diameter=numeric(q.diameter), vc=numeric(q.vc), feed=numeric(q.feed), ap=numeric(q.ap),
    teeth=numeric(q.teeth),fz=numeric(q.fz),pitch=numeric(q.pitch),starts=numeric(q.starts),length=numeric(q.length),preDiameter=numeric(q.preDiameter);
  const manualRpm=q.mode==="G97"&&!absent(q.rpmInput), rpmInput=numeric(q.rpmInput);
  const ae=milling&&!absent(q.ae)?numeric(q.ae):null;
  function check(v,label,min=0,inclusive=false){if(!Number.isFinite(v)||(inclusive?v<min:v<=min)){errors.push(label+": "+(inclusive?"нужно неотрицательное число.":"нужно число больше нуля."));return false;}return true;}
  const dOk=check(diameter,"Диаметр");
  if(manualRpm)check(rpmInput,"Заданные обороты");else check(vc,"Скорость резания");
  if(!milling&&!synchronized)check(feed,"Подача");
  if(milling){
    if(!Number.isSafeInteger(teeth)||teeth<1)errors.push("Число эффективных зубьев должно быть положительным целым.");
    check(fz,"Подача на зуб");
    if(ae!==null)check(ae,"Радиальная ширина резания Ae");
  }
  if(synchronized){
    check(pitch,"Шаг резьбы");
    if(!Number.isSafeInteger(starts)||starts<1)errors.push("Число заходов должно быть положительным целым.");
  }
  if(!absent(q.length))check(length,"Длина прохода",0,true);
  if(!absent(q.preDiameter)&&(op.id==="drill-enlarge"||op.id==="ream")){
    if(check(preDiameter,"Диаметр предварительного отверстия")&&preDiameter>=diameter)errors.push("Предварительное отверстие должно быть меньше диаметра инструмента.");
  } else preDiameter=NaN;
  const end=resolveEndDiameter(q), endDiameter=end.endDiameter, ends=endDiameter!==null;
  if(end.error)errors.push(end.error);
  if(end.ap!==null)ap=end.ap;
  if(op.fields.includes("ap"))check(ap,"Глубина резания");
  if((op.family==="turning"||op.id==="groove-external")&&dOk&&Number.isFinite(ap)&&ap>=diameter/2)errors.push("Радиальная глубина должна быть меньше радиуса. Для прохода до оси используется отрезание.");
  const explicitProfile=q.profile;
  if(!explicitProfile||typeof explicitProfile!=="object"||Array.isArray(explicitProfile))errors.push("Не выбран профиль станка.");
  const p=explicitProfile&&typeof explicitProfile==="object"?explicitProfile:{};
  if(spindle==="live"&&p.liveTool===false)errors.push("Приводной инструмент отключён в профиле.");
  const maxD = diameterLimit(p,op,spindle);
  const maxCutDiameter=Math.max(diameter,ends?endDiameter:diameter,op.id==="groove-internal"?diameter+2*ap:diameter);
  if(!absent(maxD)){const bound=numeric(maxD);if(check(bound,"Предел диаметра в профиле")&&maxCutDiameter>bound)errors.push("Диаметр больше заданного предела профиля.");}

  const spindleKey=spindle==="live"?"liveRpm":"mainRpm";
  const capKeys=[spindleKey,...(spindle==="main"?["holdingRpm","chuckRpm"]:["liveHoldingRpm"]),"userRpm"];
  const caps=[];
  for(const key of capKeys) {
    if(absent(p[key]))continue;
    const cap=numeric(p[key]);if(check(cap,"Предел оборотов: "+(capLabels[key]??"крепление приводного инструмента")))caps.push({key,rpm:cap});
  }
  if(!absent(q.rpmLimit)){const cap=numeric(q.rpmLimit); if(check(cap,"Предел оборотов"))caps.push({key:"rpmLimit",rpm:cap});}
  else if(q.mode==="G96")errors.push("Для G96 введи ограничение оборотов.");
  if(absent(p[spindleKey]))warnings.push(spindle==="live"?"Предел приводного инструмента неизвестен; получено только расчётное значение, не настройка для станка.":"Предел основного шпинделя неизвестен. Сверь настройки и оснастку.");
  if(spindle==="main"&&(absent(p.holdingRpm)||absent(p.chuckRpm)))warnings.push("Не все ограничения патрона и закрепления указаны.");
  if(errors.length)return fail();
  const vDiameter=op.family==="boring"&&ends?endDiameter:diameter;
  if(manualRpm)vc=vcFor(rpmInput,vDiameter);
  const theoreticalRpm=manualRpm?rpmInput:rpmFor(vc,vDiameter);
  const capEntry=caps.reduce((a,b)=>a.rpm<=b.rpm?a:b,{rpm:Infinity,key:null});
  const cap=capEntry.rpm;
  const rpm=Math.min(theoreticalRpm,cap);
  const effectiveVc=vcFor(rpm,vDiameter);
  if(!Number.isFinite(theoreticalRpm)||!Number.isFinite(vc)||!Number.isFinite(rpm)||rpm<=0||!Number.isFinite(effectiveVc)){errors.push("Исходные данные выходят за диапазон расчёта.");return fail();}
  const programmedRpm=Math.min(Math.round(rpm),Math.floor(cap));
  if(q.mode==="G97"&&programmedRpm<1)warnings.push("Расчёт ниже 1 об/мин: целого значения S для ручного переноса нет.");
  if(theoreticalRpm>cap)warnings.push("Расчётные обороты выше предела: "+(capLabels[capEntry.key]??"крепление приводного инструмента")+". Показано значение с ограничением.");
  if(q.mode==="G96"){
    if(numeric(q.rpmLimit)>cap)warnings.push("Введённый предел оборотов выше ограничения профиля; используется меньший.");
    warnings.push("При G96 обороты меняются с диаметром до установленного предела; показанная минутная подача относится к указанному расчётному диаметру.");
  }

  const normalized={...q,diameter,vc,feed,ap,ae,endDiameter:ends?endDiameter:null,teeth,fz,pitch,starts,length:Number.isFinite(length)?length:null,preDiameter:Number.isFinite(preDiameter)?preDiameter:null};
  const stats=families[op.family](normalized,op,rpm);
  const {feedPerRev,feedPerMinute,geometry,lead=null,feedPerTooth=null}=stats;
  if(!Number.isFinite(feedPerRev)||feedPerRev<=0||!Number.isFinite(feedPerMinute)||feedPerMinute<=0||
    (geometry.value!==null&&!Number.isFinite(geometry.value))){
    errors.push("Результат выходит за допустимый числовой диапазон.");return fail();
  }
  const timeMinutes=estimateTime(normalized,stats,cap);
  if(timeMinutes!==null&&!Number.isFinite(timeMinutes)){errors.push("Время прохода выходит за допустимый числовой диапазон.");return fail();}
  let rangeStatus="unknown";
  const ranges=input.ranges??input.tool?.ranges;
  const out = [];
  if(ranges&&typeof ranges==="object"){
    for(const [key,value,label] of [["vc",vc,"Vc"],["feed",feedPerRev,"Fn"],["fz",fz,"Fz"],["ap",ap,"Ap"],["ae",ae,"Ae"]]){
      if(key==="feed"&&(milling||synchronized)||key==="fz"&&!milling||key==="ap"&&!op.fields.includes("ap")||key==="ae"&&ae===null)continue;
      const bounds=ranges[key]??(key==="feed"?ranges.fn:null);
      if(!Array.isArray(bounds)||bounds.length!==2||!bounds.every(Number.isFinite)||bounds[0]<=0||bounds[0]>bounds[1])continue;
      if(rangeStatus==="unknown")rangeStatus="within";
      // A depth derived from two diameters inherits their subtraction error.
      // Keep full precision in the result; allow that error only in this comparison.
      const scale=key==="ap"&&end.ap!==null?Math.max(diameter,endDiameter):0;
      const tolerance=Number.EPSILON*4*Math.max(Math.abs(value),...bounds,scale);
      if(value<bounds[0]-tolerance||value>bounds[1]+tolerance)out.push(label);
      else if(key==="vc"&&theoreticalRpm>cap&&effectiveVc<bounds[0]-tolerance)out.push("фактическая Vc при ограничении");
    }
  }
  if(out.length){rangeStatus="outside";warnings.push("Вне диапазона источника: "+out.join(", ")+".");}
  if(input.compatible===false){rangeStatus="incompatible";warnings.push("Совместимость выбранного инструмента и материала не подтверждена для этой операции.");}
  if(rangeStatus==="unknown")warnings.push("Режим производителя для этой комбинации не подтверждён.");
  warnings.push("Расчёт не подтверждает безопасность режима и не является NC-программой.");
  const s=q.mode==="G96"?vc:rpm;
  const f=milling&&q.feedMode==="G95"?feedPerRev:q.feedMode==="G94"?feedPerMinute:feedPerRev;
  const fUnit=q.feedMode==="G94"?"мм/мин":"мм/об";
  cards.push(card(q.mode==="G96"?"Скорость резания S":"Обороты шпинделя S",s,q.mode==="G96"?"м/мин":"об/мин"),
    card("Подача F",f,fUnit),geometry,card("Минутная подача",feedPerMinute,"мм/мин"));
  return {ok:true,errors,warnings,cards,operation:op.id,mode:q.mode,feedMode:q.feedMode,spindle,rpm,theoreticalRpm,referenceDiameter:vDiameter,effectiveVc,
    programmedRpm:q.mode==="G97"&&programmedRpm>=1?programmedRpm:null,rpmCap:Number.isFinite(cap)?cap:null,feedPerMinute,feedPerRev,feedPerTooth,lead,ap:op.fields.includes("ap")?ap:null,apFromEndDiameter:end.ap!==null,ae,timeMinutes,rangeStatus};
}
