import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {tools,materials,families} from '../../data/catalog.js';
import {holderCatalog,checkHolderFit} from '../../data/holders.js';
import {normalizeMarking,recommendationFor} from '../../data/selector.js';

test('audit preserves exact identity IDs and catalogue totals',()=>{
 const ids=tools.map(t=>t.id).sort().join('\n');
 assert.equal(createHash('sha256').update(ids).digest('hex'),'4023a63eb94ac69023f64f7c7382b913464578d7203f1fb6d217bf992a7c2d9c');
 assert.deepEqual([tools.length,holderCatalog.length,materials.length,families.length],[533,5,25,17]);
 assert.equal(new Set(tools.map(t=>[t.manufacturer,t.designation,t.grade].map(normalizeMarking).join('|'))).size,533);
 for(const t of tools.filter(x=>x.status==='identity-verified')){
   assert.ok(t.manufacturer&&t.designation&&t.grade&&new URL(t.source).protocol==='https:',t.id);
 }
 for(const h of holderCatalog)for(const id of h.linkedToolIds){
   const tool=tools.find(t=>t.id===id);
   assert.equal(tool.holderId,h.id);
   assert.equal(checkHolderFit(h,tool).status,'matched');
 }
});

test('Mitsubishi ranges do not bleed into a different grade, geometry or operation',()=>{
 const enriched=tools.filter(t=>t.manufacturer==='Mitsubishi Materials'&&t.manufacturerRanges?.length);
 assert.equal(enriched.length,11);
 assert.equal(enriched.reduce((n,t)=>n+t.manufacturerRanges.length,0),26);
 for(const t of enriched){
   assert.equal(t.designation[1],'N');
   assert.deepEqual(t.materialGroups,['P']);
   assert.deepEqual(t.ranges,{});
   for(const e of t.manufacturerRanges){
     assert.equal(e.grade,t.grade);
     assert.equal(e.chipbreaker,t.chipbreaker);
     assert.equal(e.operationScope,'external-turning');
     assert.equal(e.insertReliefDeg,0);
     assert.deepEqual(e.hardnessHB,[180,280]);
     assert.match(e.source,/^https:\/\/data\.mmc-carbide\.com\/.*#page=(38|39)$/);
     for(const field of ['vc','feed','depth'])assert.ok(e[field].length===2&&e[field][0]>0&&e[field][1]>=e[field][0]);
   }
   assert.equal(recommendationFor(t,'steel45','turn-rough').status,'manual');
   assert.equal(recommendationFor(t,'steel45','boring').status,'manual');
 }
 const ma=tools.find(t=>t.id==='mmc-10635667');
 assert.deepEqual(ma.manufacturerRanges.map(x=>x.cuttingCondition),['stable','general','unstable']);
 assert.deepEqual(ma.manufacturerRanges[0].vc,[250,390]);
 assert.deepEqual(ma.manufacturerRanges[0].feed,[.20,.50]);
 assert.deepEqual(ma.manufacturerRanges[0].depth,[.30,4]);
 const ma6115=tools.find(t=>t.id==='mmc-10623831');
 assert.equal(ma6115.manufacturerRanges.length,1,'do not borrow general/unstable ranges from MC6125');
 assert.deepEqual(ma6115.manufacturerRanges[0].vc,[230,440]);
 const mp=tools.find(t=>t.id==='mmc-10638910');
 assert.deepEqual(mp.manufacturerRanges[0].feed,[.16,.50]);
 const lp=tools.find(t=>t.id==='mmc-10637234');
 assert.deepEqual(lp.manufacturerRanges[0].depth,[.30,2]);
 assert.equal(recommendationFor(tools.find(t=>t.id==='sandvik-7860839'),'steel20','turn-rough').status,'manual');
});
