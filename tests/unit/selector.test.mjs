import test from 'node:test';
import assert from 'node:assert/strict';
import {tools,materials} from '../../data/catalog.js';
import {holderCatalog,holders,parseInsertSeat,decodeHolder} from '../../data/holders.js';
import {normalizeMarking,describeTool,searchTools,assessHolderFit,recommendationFor} from '../../data/selector.js';

const reference=tools.find(t=>t.id==='tnmg160404-gf-pt8020a');
const personal=holders[0];
test('free text can match a compact partial or complete marking, maker and grade',()=>{
 assert.equal(normalizeMarking('tNmg 16-04–04—gf'),'TNMG160404GF');
 assert.deepEqual(searchTools(tools,{query:'tNmg 16-04–04—gf  pt 8020 a'}).map(t=>t.id),[reference.id]);
 assert.equal(searchTools(tools,{query:'pt8020'}).length,1);
 const found=searchTools(tools,{query:'mitsubishi  mc6125'});
 assert.ok(found.length>3);
 assert.ok(found.every(t=>t.manufacturer==='Mitsubishi Materials'&&t.grade==='MC6125'));
 assert.equal(searchTools(tools,{query:'---'}).length,tools.length);
});
test('facets combine without assuming unlisted material compatibility',()=>{
 const f={manufacturer:'MITSUBISHI Materials',grade:'mc6125',shape:'C',chipbreaker:'ma',material:'P',operation:'turn-rough'};
 assert.ok(searchTools(tools,f).some(t=>t.id==='mmc-10635667'));
 assert.deepEqual(searchTools(tools,{...f,operation:'mill'}),[]);
 assert.deepEqual(searchTools(tools,{...f,material:'aisi304'}),[]);
 assert.ok(searchTools(tools,{operation:'thread-external'}).every(t=>!t.designation.startsWith('MMT16IR')));
 assert.ok(searchTools(tools,{operation:'thread-internal'}).every(t=>!t.designation.startsWith('MMT16ER')));
 assert.deepEqual(searchTools(tools,{operation:'tap'}),[]);
 for(const operation of ['center-drill','ream','drill-enlarge']) assert.deepEqual(searchTools(tools,{operation}),[]);
 assert.ok(searchTools(tools,{operation:'drill'}).some(t=>t.family==='SOMX'));
 assert.deepEqual(describeTool(reference),{type:'turning',family:'TNMG',shape:'T',shapeLabel:'Треугольник 60°',chipbreaker:'GF',manufacturer:'',grade:'PT8020A'});
});
test('confirmed holder filter excludes coded geometry-only matches',()=>{
 const candidate={...reference,id:'unlinked',designation:'TNMG 16 04 08'};
 assert.equal(assessHolderFit(candidate,personal).status,'unknown');
 assert.equal(assessHolderFit('TNMG160404-GF',personal).status,'compatible');
 assert.equal(assessHolderFit('TNMN160404',personal).status,'incompatible');
 assert.equal(assessHolderFit('TNMG220404-GF',personal).status,'incompatible');
 assert.deepEqual(searchTools([candidate,reference],{holder:personal.id}),[reference]);
 assert.deepEqual(searchTools([candidate,reference],{holder:'missing'}),[]);
 assert.equal(parseInsertSeat('CCGT03S101M-FSF').thickness,'S1');
 assert.equal(decodeHolder('MVJNR 2525M16')[2][1].endsWith('100°'),true);
});
test('manufacturer holder pairs are exact identities and do not confirm physical seating',()=>{
 const h=holderCatalog.find(x=>x.id==='boehlerit-6406123');
 const t=tools.find(x=>x.id==='boehlerit-6411838');
 assert.equal(assessHolderFit(t,h).status,'compatible');
 assert.equal(assessHolderFit(t,personal).status,'unknown');
 assert.equal(assessHolderFit(reference,h).status,'unknown');
 assert.equal(h.machine,null);
 assert.ok(holderCatalog.every(h=>h.sources.every(x=>/^https:\/\//.test(x.url))));
 assert.ok(holderCatalog.every(h=>h.linkedToolIds.every(id=>tools.some(t=>t.id===id&&t.holderId===h.id))));
});
test('package names canonical units, but does not promote unknown groups or operation',()=>{
 const a=recommendationFor(reference,'aisi304','turn-rough');
 assert.equal(a.status,'package');
 assert.deepEqual(a.ranges,{vc:[60,180],fn:[.05,.15],ap:[.15,1.50]});
 for(const m of ['steel45','titanium','aisi430','P','H'])assert.equal(recommendationFor(reference,m,'turn-rough').status,'manual');
 assert.equal(recommendationFor(reference,'aisi304','boring').status,'manual');
 assert.equal(recommendationFor(reference,'aisi304','drill').status,'manual');
 const t=tools.find(x=>x.id==='sandvik-7860839');
 assert.equal(recommendationFor(t,'steel20','turn-rough').status,'manual');
});
test('provenance and exact material/operation mandatory for manufacturer ranges',()=>{
 const r={materialId:'aisi304',operationId:'turn-finish',status:'manufacturer-verified',source:'https://example.com/item',ranges:{vc:[50,100],fn:[.05,.07]}};
 const t={...reference,status:'identity-verified',recommendations:[r]};
 assert.equal(recommendationFor(t,'aisi304','turn-finish').status,'manufacturer');
 assert.equal(recommendationFor(t,'aisi316','turn-finish').status,'manual');
 assert.equal(recommendationFor(t,'aisi304','turn-rough').status,'manual');
 assert.equal(recommendationFor({...t,status:'user-entered'},'aisi304','turn-finish').status,'manual');
 assert.equal(recommendationFor({...t,recommendations:[{...r,ranges:{vc:[100,50]}}]},'aisi304','turn-finish').status,'manual');
});
test('catalog provenance, marks, duplicate identities and group integrity',()=>{
 const keys=tools.map(t=>[t.manufacturer,t.designation,t.grade].map(normalizeMarking).join('|'));
 assert.equal(new Set(keys).size,tools.length);
 assert.ok(tools.every(t=>t.designation&&t.grade&&t.materialGroups.every(g=>materials.some(m=>m.group===g))));
 assert.ok(tools.filter(t=>t.status==='identity-verified').every(t=>t.manufacturer&&t.source.startsWith('https://')));
 assert.equal(tools.filter(t=>Object.keys(t.ranges??{}).length).length,1);
});

test('personal taps, reamers and cutoff tools are not accepted as generic operations', () => {
 const personal=[
  {id:'tap',type:'threading',category:'tap'}, {id:'ream',type:'drilling',category:'reamer'}, {id:'cut',type:'grooving',category:'parting-tool'},
 ];
 for(const [operation,id] of [['tap','tap'],['ream','ream'],['parting','cut']])
  assert.deepEqual(searchTools(personal,{operation}).map(x=>x.id),[id]);
 for(const operation of ['thread-external','drill','groove-face'])
  assert.deepEqual(searchTools(personal,{operation}),[]);
});
