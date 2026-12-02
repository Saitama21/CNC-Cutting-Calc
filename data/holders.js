// Independent from cutting data: this is holder fit geometry, never a speed cap.
export const holders=Object.freeze([Object.freeze({
 id:'tengyue-ck52pt-y-mtjnr2525m16',label:'MTJNR2525M16',
 machine:'Tengyue CK52PT-Y',application:'Наружное точение',
 stamp:'TN□□1604□□',additionalStamp:'505F',manufacturer:null,verifiedBy:'user-photo',
 image:'public/assets/mtjnr2525m16-user.webp',
 seat:{shape:'T',clearance:'N',size:'16',thickness:'04'},
 linkedToolIds:['tnmg160404-gf-pt8020a'],
 nominal:{shankHeightMm:25,shankWidthMm:25,overallLengthMm:150,enteringAngleDeg:93,insertIncludedAngleDeg:60,insertClearanceDeg:0,hand:'R'},
 sources:[
  {label:'ISO 5608:2012: обозначения державок',url:'https://www.iso.org/standard/60180.html'},
  {label:'Boehlerit: MTJNR 2525M16, посадка TN..1604..',url:'https://eshop.boehlerit.com/products/6406123/'},
  {label:'Tungaloy: MTJNR2525M16, номинальная геометрия',url:'https://webshop.tungaloyindia.com/catalogue/product/2056525'},
  {label:'TaeguTec: пример другой посадки под тем же основным кодом',url:'https://www.imc-companies.com/taegutec/ttkcatalog/item.aspx?GFSTYP=M&app=13&cat=3600400&fnum=115&isoD=1&mapp=IS'}
 ]
})]);
const compact = x => typeof x==='string'?x.trim().toUpperCase().replace(/[ \t\u00a0\-–]/g,''):'';
export function decodeHolder(code){
 // Decode the covered external rectangular-shank family only. Unknown codes are not inferred.
 const m=compact(code).match(/^(M)(T)(J)(N)([RL])(\d{2})(\d{2})(M)(16)$/);
 if(!m||+m[6]===0||+m[7]===0)return null;
 return [
  ['M','Крепление сверху и через отверстие; конкретный механизм зависит от исполнения'],
  ['T','Треугольная пластина, угол при вершине 60°'],
  ['J','Стиль державки: главный угол в плане 93°'],
  ['N','Задний угол пластины 0° (отрицательная геометрия)'],
  [m[5],m[5]==='R'?'Правое исполнение':'Левое исполнение'],
  [m[6]+m[7],'Номинальный хвостовик '+Number(m[6])+' × '+Number(m[7])+' мм (высота × ширина)'],
  ['M','Длина по коду 150 мм, не вылет из револьвера'],
  ['16','Размер пластины 16 по ISO; толщину проверяют отдельно']
 ];
}
export function checkHolderFit(holder,toolOrDesignation){
 const raw=typeof toolOrDesignation==='string'?toolOrDesignation:toolOrDesignation?.designation??toolOrDesignation?.label;
 const m=typeof raw==='string'&&raw.trim().toUpperCase().match(/^([A-Z]{4})[ \u00a0-]*(\d{2})[ \u00a0-]*(\d{2})[ \u00a0-]*(\d{2})(?:\s*[-–]\s*[A-Z0-9]+)?(?:\s*[·]\s*[A-Z0-9]+)?$/);
 if(!holder?.seat||!m)return {status:'unknown',text:'Нужна полная читаемая маркировка пластины и известная посадка державки.'};
 const shape=m[1][0],clearance=m[1][1],size=m[2],thickness=m[3];
 if([shape,clearance,size,thickness].some((x,i)=>x!==[holder.seat.shape,holder.seat.clearance,holder.seat.size,holder.seat.thickness][i])){
  return {status:'incompatible',text:'Форма, задний угол, размер или код толщины не совпадают с маркировкой посадки.'};
 }
 const confirmed=holder.linkedToolIds?.includes(toolOrDesignation?.id)||m[0].replace(/[\s–]/g,x=>x==='–'?'-':'')==='TNMG160404-GF';
 if(confirmed)return {status:'matched',text:'Подходит по маркировке посадки TN□□1604□□ на фото. Установку пластины на станке отдельно не проверяли.'};
 return {status:'geometry-match',text:'Код посадки совпадает. Для этой пластины отдельно проверьте отверстие, прижим и фактическую установку.'};
}
