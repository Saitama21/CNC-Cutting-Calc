export const fieldMeta = Object.freeze({
  diameter:{label:"Диаметр D",unit:"мм",min:1,max:200,step:.1},
  endDiameter:{label:"Конечный диаметр",unit:"мм",min:0,max:200,step:.1,optional:true},
  vc:{label:"Скорость резания Vc",unit:"м/мин",min:1,max:300,step:1},
  feed:{label:"Подача F",unit:"мм/об",min:.01,max:.5,step:.01},
  ap:{label:"Глубина резания Ap",unit:"мм",min:.01,max:5,step:.01},
  width:{label:"Ширина канавки",unit:"мм",min:.1,max:10,step:.1},
  length:{label:"Длина прохода",unit:"мм",min:.1,max:100,step:.1,optional:true},
  teeth:{label:"Число эффективных зубьев Z",unit:"",min:1,max:12,step:1},
  fz:{label:"Подача на зуб Fz",unit:"мм/зуб",min:.005,max:.3,step:.005},
  ae:{label:"Радиальная ширина Ae",unit:"мм",min:.01,max:200,step:.01,optional:true},
  rpmInput:{label:"Заданные обороты S (G97)",unit:"об/мин",min:1,max:10000,step:1,optional:true},
  pitch:{label:"Шаг резьбы P",unit:"мм",min:.25,max:6,step:.05},
  starts:{label:"Число заходов",unit:"",min:1,max:8,step:1}
});
const turn = ["diameter","vc","feed","ap"];
const hole = ["diameter","vc","feed","length"];
const threading = ["diameter","vc","pitch","starts"];
function op(id,label,family,fields,extra={}) {
  return Object.freeze({id,label,family,fields:Object.freeze(fields),css:false,spindle:"main",...extra});
}
const radial = {css:true,radial:true};
export const operations = Object.freeze([
  op("turn-rough","Наружное точение · черновое","turning",turn,{css:true}),
  op("turn-finish","Наружное точение · чистовое","turning",turn,{css:true}),
  op("boring","Внутренняя расточка","boring",turn,{css:true}),
  op("facing","Торцевание","facing",["diameter","vc","feed","endDiameter"],radial),
  op("groove-external","Наружная канавка","grooving",turn,radial),
  op("groove-internal","Внутренняя канавка","grooving",turn,radial),
  op("groove-face","Торцевая канавка","grooving",turn,{css:true}),
  op("parting","Отрезание","grooving",["diameter","vc","feed","endDiameter"],radial),
  op("center-drill","Центровочное сверление","drilling",hole),
  op("drill","Сверление","drilling",hole),
  op("drill-enlarge","Рассверливание","drilling",hole),
  op("ream","Развёртывание","drilling",hole),
  op("mill","Фрезерование","milling",["diameter","vc","teeth","fz"],{spindle:"live"}),
  op("thread-external","Нарезание наружной резьбы","threading",threading),
  op("thread-internal","Нарезание внутренней резьбы","threading",threading),
  op("tap","Нарезание резьбы метчиком","threading",threading)
]);
export const defaults = Object.freeze({
  operation:"turn-rough",diameter:32,vc:75,feed:.1,ap:.3,width:3,
  endDiameter:null,length:null,teeth:3,fz:.05,ae:null,pitch:1.5,starts:1,rpmInput:null,rpmLimit:null,mode:"G97",feedMode:"G95",
  profile:Object.freeze({id:"tengyue-ck52pt-y",mainRpm:4000,liveRpm:null,holdingRpm:null,chuckRpm:null,userRpm:null})
});
