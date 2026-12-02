import test from 'node:test';
import assert from 'node:assert/strict';
import {tools,families,materials,rangesFor} from '../../data/catalog.js';
test('identities, grades, sources and materials are structured',()=>{
 assert.equal(new Set(tools.map(x=>x.id)).size,tools.length);
 assert.equal(new Set(materials.map(x=>x.id)).size,materials.length);
 assert.ok(tools.length>=500);
 assert.ok(families.length>=16);
 assert.ok(tools.filter(x=>x.status!=='package-verified').every(x=>/^https:\/\//.test(x.source)));
});
test('operator transcription is not general material recommendation',()=>{
 const t=tools.find(x=>x.id==='tnmg160404-gf-pt8020a');
 assert.equal(t.status,'package-verified');
 assert.deepEqual(rangesFor(t,materials.find(x=>x.id==='aisi304')).vc,[60,180]);
 assert.equal(rangesFor(t,materials.find(x=>x.id==='aisi430')),null);
 assert.equal(rangesFor(t,{group:'H'}),null);
 assert.equal(rangesFor(t,materials.find(x=>x.id==='titanium')),null);
 assert.equal(rangesFor(t,materials.find(x=>x.id==='steel45')),null);
 assert.deepEqual(rangesFor(t,materials.find(x=>x.id==='heat-alloy')).vc,[30,50]);
});
