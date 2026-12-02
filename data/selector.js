import {materials, rangesFor} from './catalog.js';
import {holderCatalog, checkHolderFit, parseInsertSeat} from './holders.js';

export const shapeLabels = Object.freeze({
 C:'Ромб 80°', D:'Ромб 55°', R:'Круг', S:'Квадрат', T:'Треугольник 60°',
 V:'Ромб 35°', W:'Тригон 80°',
});

/** For searching markings, not validating or decoding them. */
export function normalizeMarking(value) {
 return String(value ?? '').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]/gu,'');
}
const normalizedEqual=(a,b)=>normalizeMarking(a)===normalizeMarking(b);
const operationIds=Object.freeze({
 'turn-rough':'turning','turn-finish':'turning',boring:'turning',facing:'turning',
 'groove-external':'grooving','groove-internal':'grooving','groove-face':'grooving',parting:'grooving',
 'center-drill':'centering',drill:'drilling','drill-enlarge':'enlarging',ream:'reamer',
 mill:'milling','thread-external':'threading','thread-internal':'threading',tap:'tap',
});
const materialRecord = value => {
 if(typeof value==='object'&&value)return value;
 return materials.find(m=>normalizedEqual(m.id,value)||normalizedEqual(m.label,value))
  ?? (/^[PMKNSHX]$/i.test(value??'')?{group:String(value).toUpperCase()}:null);
};
const holderRecord = value => typeof value==='object'&&value?value:
 holderCatalog.find(h=>normalizedEqual(h.id,value)||normalizedEqual(h.label,value))??null;

function marking(tool) {
 return tool?.designation ?? tool?.marking ?? tool?.label;
}

export function describeTool(tool) {
 const type=tool?.type??'';
 const seat=type==='turning'?parseInsertSeat(marking(tool)):null;
 const family=tool?.family??seat?.letters??'';
 const shape=tool?.shape??seat?.shape??(type==='turning'&&Object.hasOwn(shapeLabels,family[0])?family[0]:'');
 return {type,family,shape,shapeLabel:shapeLabels[shape]??shape,chipbreaker:tool?.chipbreaker??'',manufacturer:tool?.manufacturer??'',grade:tool?.grade??''};
}

/** Coarse operation-family eligibility is not a validated cutting recipe. */
export function matchesOperation(tool, operation) {
 const id=typeof operation==='object'?operation?.id:operation;
 if(!id)return true;
 if(tool?.type==='manual')return true;
 const declared=tool?.operationIds??tool?.operations;
 if(Array.isArray(declared)&&declared.length)return declared.includes(id);
 const designation=normalizeMarking(marking(tool));
 if(tool?.category==='tap')return id==='tap';
 if(tool?.category==='reamer')return id==='ream';
 if(tool?.category==='parting-tool')return id==='parting';
 if(id==='thread-external'&&/^MMT\d+I/.test(designation))return false;
 if(id==='thread-internal'&&/^MMT\d+E/.test(designation))return false;
 return tool?.type===(operationIds[id]??id);
}

export function assessHolderFit(tool, holder) {
 const value=holderRecord(holder);
 const raw=tool?.designation||!tool?.marking?tool:{...tool,designation:tool.marking};
 const fit=checkHolderFit(value,raw);
 return {
  status:{matched:'compatible','geometry-match':'unknown',incompatible:'incompatible',unknown:'unknown'}[fit.status],
  evidence:fit.status,
  reasons:[fit.text],
 };
}

/**
 * Return source-scoped ranges only. Group eligibility does not turn a
 * magazine example or a chipbreaker envelope into a recommendation.
 */
export function recommendationFor(tool,material,operation) {
 const m=materialRecord(material);
 if(!tool||!m)return {status:'manual',ranges:null,note:'Введите параметры вручную или выберите инструмент и материал.'};
 if(!matchesOperation(tool,operation))return {status:'manual',ranges:null,note:'Недостаточно данных для выбранной операции с этим инструментом.'};
 const op=typeof operation==='object'?operation?.id:operation;
 if(tool.status==='package-verified'){
  if(!['turn-rough','turn-finish'].includes(op)||!m.id)
   return {status:'manual',ranges:null,note:'На этикетке нет отдельного режима для этой операции или материала.'};
  const ranges=rangesFor(tool,m);
  return ranges?{status:'package',ranges:canonicalRanges(ranges),note:'Диапазоны с этикетки, а не проверенный режим для станка; значения не выставляются автоматически.'}
    :{status:'manual',ranges:null,note:'Для выбранного материала численные данные с этикетки неприменимы либо отсутствуют.'};
 }
 // Authoritative data needs a specific material, operation and direct provenance.
 // Generic ranges, stock tags and conditional manufacturerRanges do not count.
 const authoritative=['identity-verified','manufacturer-verified'].includes(tool.status);
 const record=authoritative&&tool.recommendations?.find?.(r=>r.materialId===m.id&&r.operationId===op&&
  r.status==='manufacturer-verified'&&/^https:\/\//.test(r.source??'')&&
  validNumericRanges(r.ranges));
 return record?{status:'manufacturer',ranges:canonicalRanges(record.ranges),note:record.note??'Диапазон производителя.',source:record.source}
  :{status:'manual',ranges:null,note:'Нет подтверждённой рекомендации для этой комбинации. Введите значения вручную.'};
}

function canonicalRanges(ranges) {
 return Object.fromEntries(Object.entries(ranges).map(([k,v])=>[{feed:'fn',depth:'ap'}[k]??k,[...v]]));
}

function validNumericRanges(ranges) {
 return !!ranges&&Object.keys(ranges).length>0&&Object.entries(ranges).every(([key,r])=>
  ['vc','fn','fz','ap','ae','feed','depth'].includes(key)&&Array.isArray(r)&&r.length===2&&
  r.every(n=>Number.isFinite(n)&&n>0)&&r[0]<=r[1]);
}

export function searchTools(records,filter={}) {
 const {query,manufacturer,grade,shape,chipbreaker,material,operation,holder}=filter;
 const m=materialRecord(material);
 const needle=normalizeMarking(query);
 const parts=String(query??'').split(/\s+/).map(normalizeMarking).filter(Boolean);
 return (records??[]).filter(tool=>{
  const desc=describeTool(tool);
  if(manufacturer&&!normalizedEqual(desc.manufacturer,manufacturer))return false;
  if(grade&&!normalizedEqual(desc.grade,grade))return false;
  if(shape&&![desc.shape,desc.shapeLabel,desc.family].some(v=>normalizedEqual(v,shape)))return false;
  if(chipbreaker&&!normalizedEqual(desc.chipbreaker,chipbreaker))return false;
  if(material&&(!m||!tool.materialGroups?.includes(m.group)&&
    !(tool.status==='user-entered'&&normalizedEqual(tool.materialLabel,m.label))))return false;
  if(operation&&!matchesOperation(tool,operation))return false;
  if(holder&&assessHolderFit(tool,holder).status!=='compatible')return false;
  if(!needle)return true;
  const fields=[marking(tool),tool.label,desc.grade,desc.manufacturer,desc.family,desc.chipbreaker,tool.id,tool.holder].map(normalizeMarking);
  return fields.some(v=>v.includes(needle))||parts.length>1&&parts.every(token=>fields.some(v=>v.includes(token)));
 });
}
