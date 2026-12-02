// Independent from cutting data: this is holder fit geometry, never a speed cap.
export const holders=Object.freeze([Object.freeze({
 id:'tengyue-ck52pt-y-mtjnr2525m16',label:'MTJNR2525M16',
 machine:'Tengyue CK52PT-Y',application:'Наружное точение',
 stamp:'TN□□1604□□',additionalStamp:'505F',manufacturer:null,verifiedBy:'user-photo',
 image:'public/assets/mtjnr2525m16-user.webp',
 seat:{shape:'T',clearance:'N',size:'16',thickness:'04',requiresFixingHole:true},
 linkedToolIds:['tnmg160404-gf-pt8020a'],
 nominal:{shankHeightMm:25,shankWidthMm:25,overallLengthMm:150,enteringAngleDeg:93,insertIncludedAngleDeg:60,insertClearanceDeg:0,hand:'R'},
 sources:[
  {label:'ISO 5608:2012: обозначения державок',url:'https://www.iso.org/standard/60180.html'},
  {label:'Boehlerit: MTJNR 2525M16, посадка TN..1604..',url:'https://eshop.boehlerit.com/products/6406123/'},
  {label:'Tungaloy: MTJNR2525M16, номинальная геометрия',url:'https://webshop.tungaloyindia.com/catalogue/product/2056525'},
  {label:'TaeguTec: пример другой посадки под тем же основным кодом',url:'https://www.imc-companies.com/taegutec/ttkcatalog/item.aspx?GFSTYP=M&app=13&cat=3600400&fnum=115&isoD=1&mapp=IS'}
 ]
})]);
// References are separate manufacturer SKUs, never fitted to the user's machine by inference.
const makerRows=[
 ['6406123','MTJNR 2525M16','T',60,93,'R','Рычажный прижим с верхним пальцем',['boehlerit-6411838']],
 ['6406119','MTJNL 2525M16','T',60,93,'L','Рычажный прижим с верхним пальцем',['boehlerit-5140017']],
 ['6406361','PTFNL 2525M16','T',60,90,'L','Рычажный прижим',['boehlerit-5029153']],
 ['6418107','MVJNR 2525M16','V',35,100,'R','Рычажный прижим с верхним пальцем',[]],
];
export const manufacturerHolders=Object.freeze(makerRows.map(([sku,label,shape,insertIncludedAngleDeg,enteringAngleDeg,hand,clamping,linkedToolIds])=>Object.freeze({
 id:'boehlerit-'+sku,label,manufacturer:'Boehlerit',application:'Наружное точение',machine:null,
 verifiedBy:'manufacturer-product-page',stamp:shape+'N□□1604□□',clamping,
 seat:{shape,clearance:'N',size:'16',thickness:'04',requiresFixingHole:true},
 nominal:{shankHeightMm:25,shankWidthMm:25,overallLengthMm:150,enteringAngleDeg,insertIncludedAngleDeg,insertClearanceDeg:0,hand},
 linkedToolIds,sources:[{label:'Boehlerit · № '+sku,url:'https://eshop.boehlerit.com/products/'+sku+'/'}],
})));
export const holderCatalog=Object.freeze([...holders,...manufacturerHolders]);
const compact = x => typeof x==='string'?x.trim().toUpperCase().replace(/[ \t\u00a0\-–]/g,''):'';
export function decodeHolder(code){
 // Decode the covered external rectangular-shank family only. Unknown codes are not inferred.
 const m=compact(code).match(/^([MP])([TV])([JF])(N)([RL])(\d{2})(\d{2})(M)(16)$/);
 if(!m||+m[6]===0||+m[7]===0)return null;
 const shape=m[2]==='T'?'Треугольная пластина, угол при вершине 60°':'Ромбическая пластина, угол при вершине 35°';
 const angle={TJ:93,TF:90,VJ:100}[m[2]+m[3]];
 if(!angle)return null;
 return [
  [m[1],m[1]==='M'?'Крепление сверху и через отверстие; механизм зависит от исполнения':'Прижим через отверстие'],
  [m[2],shape],
  [m[3],'Стиль державки: главный угол в плане '+angle+'°'],
  ['N','Задний угол пластины 0° (отрицательная геометрия)'],
  [m[5],m[5]==='R'?'Правое исполнение':'Левое исполнение'],
  [m[6]+m[7],'Номинальный хвостовик '+Number(m[6])+' × '+Number(m[7])+' мм (высота × ширина)'],
  ['M','Длина по коду 150 мм, не вылет из револьвера'],
  ['16','Размер пластины 16 по ISO; толщину проверяют отдельно']
 ];
}

export function parseInsertSeat(raw){
 if(typeof raw!=='string')return null;
 const m=raw.normalize('NFKC').trim().toUpperCase().match(/^(?:[A-Z]{2}[-–—])?([A-Z]{4})[ \u00a0-]*([0-9][0-9A-Z])[ \u00a0-]*([0-9A-Z]{2})[ \u00a0-]*([0-9][0-9A-Z])(?:[ABCDEFGLMNRSTUVWXYZ]*)?(?:\s*[-–—]\s*[A-Z0-9]+(?:[-–—][A-Z0-9]+)*|(?:\s+[A-Z0-9]+(?:[-–—][A-Z0-9]+)*))?(?:\s*·\s*[A-Z0-9]+)?$/);
 if(!m)return null;
 return {letters:m[1],shape:m[1][0],clearance:m[1][1],fixingCode:m[1][3],size:m[2],thickness:m[3],radiusCode:m[4]};
}

export function checkHolderFit(holder,toolOrDesignation){
 const raw=typeof toolOrDesignation==='string'?toolOrDesignation:toolOrDesignation?.designation??toolOrDesignation?.marking??toolOrDesignation?.label;
 const insert=parseInsertSeat(raw), seat=holder?.seat;
 if(!seat||!insert)return {status:'unknown',text:'Нужна полная читаемая ISO-маркировка пластины и известная посадка державки.'};
 const keys={shape:'форма',clearance:'задний угол',size:'размер',thickness:'код толщины'};
 const mismatches=Object.keys(keys).filter(k=>insert[k]!==seat[k]).map(k=>keys[k]);
 if(mismatches.length)return {status:'incompatible',text:'Не совпадают с маркировкой посадки: '+mismatches.join(', ')+'.'};
 // ISO 1832: N/R/F indicate no fixing hole, so they cannot satisfy a documented hole-dependent clamp.
 if(seat.requiresFixingHole&&'NRF'.includes(insert.fixingCode))
  return {status:'incompatible',text:'Крепление требует отверстия, а код конструкции пластины указывает на его отсутствие.'};
 const exact=holder.linkedToolIds?.includes(toolOrDesignation?.id);
 const photoMark=holder.verifiedBy==='user-photo'&&compact(raw)==='TNMG160404GF';
 if(exact||photoMark){
  return {status:'matched',text:holder.verifiedBy==='user-photo'
   ?'Подходит по маркировке посадки TN□□1604□□ на фото. Установку пластины на станке отдельно не проверяли.'
   :'Пара указана производителем этой державки. Фактическую установку и вылет проверьте отдельно.'};
 }
 return {status:'geometry-match',text:'Форма, задний угол, размер и толщина совпадают. Для этой пары нужно подтвердить отверстие, прижим и фактическую установку.'};
}
