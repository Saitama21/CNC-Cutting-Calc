import {diameterChange,radialTime,threadLead} from "./geometry.js";
const card=(label,value,unit)=>({label,value,unit});
const g95=(q,n) => q.feedMode==="G95" ? {feedPerRev:q.feed,feedPerMinute:n*q.feed}
  : {feedPerRev:q.feed/n,feedPerMinute:q.feed};
const linear=(q,op,n) => ({...g95(q,n),geometry:card("Съём по диаметру",diameterChange(q.ap),"мм")});
const radial=(q,op,n) => {
  const end=op.id==="groove-external"?q.diameter-2*q.ap:op.id==="groove-internal"?q.diameter+2*q.ap:q.endDiameter;
  const travel=end===null?null:Math.abs(q.diameter-end)/2;
  const geometry=op.id==="facing"||op.id==="parting" ? card("Радиальный ход",travel,"мм")
    : card("Радиальная глубина",q.ap,"мм");
  return {...g95(q,n),geometry,radialEnd:end,cutPath:travel};
};
export const families=Object.freeze({
  turning:linear,
  boring:linear,
  facing:radial,
  grooving(q,op,n) {
    return op.id==="groove-face"?{...g95(q,n),geometry:card("Осевая глубина",q.ap,"мм")}:radial(q,op,n);
  },
  drilling(q,op,n) {
    const stock=q.preDiameter===null?null:(q.diameter-q.preDiameter)/2;
    const geometry=stock===null?card("Диаметр инструмента",q.diameter,"мм"):card("Припуск на сторону",stock,"мм");
    return {...g95(q,n),geometry};
  },
  milling(q,op,n) {
    const feedPerRev=q.teeth*q.fz;
    return {feedPerRev,feedPerMinute:n*feedPerRev,feedPerTooth:q.fz,geometry:card("Эффективные зубья",q.teeth,"")};
  },
  threading(q,op,n) {
    const lead=threadLead(q.pitch,q.starts);
    return {feedPerRev:lead,feedPerMinute:n*lead,lead,geometry:card("Ход резьбы",lead,"мм/об")};
  }
});
export function estimateTime(q, stats, cap) {
  // Without a final diameter there is no radial CSS path to integrate.
  if(Object.hasOwn(stats,"radialEnd")&&stats.radialEnd===null&&q.mode==="G96")return null;
  const path=stats.cutPath??q.length;
  if(path===null)return null;
  if(stats.radialEnd!=null&&q.mode==="G96")return radialTime(q.diameter,stats.radialEnd,q.vc,cap,stats.feedPerRev);
  return path/stats.feedPerMinute;
}
