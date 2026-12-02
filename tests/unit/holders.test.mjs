import test from 'node:test';
import assert from 'node:assert/strict';
import {holders,decodeHolder,checkHolderFit} from '../../data/holders.js';
import {tools} from '../../data/catalog.js';
const h=holders[0],t=tools.find(x=>x.id==='tnmg160404-gf-pt8020a');
test('holder photo identity, linked insert and nominal ISO geometry are separate from actual machine measurements',()=>{
 assert.equal(h.stamp,'TN□□1604□□');assert.equal(h.manufacturer,null);
 assert.equal(h.nominal.enteringAngleDeg,93);assert.equal(h.nominal.insertIncludedAngleDeg,60);
 assert.equal(h.nominal.overallLengthMm,150);assert.equal(h.nominal.shankWidthMm,25);
 assert.equal(checkHolderFit(h,t).status,'matched');assert.equal(t.holderId,h.id);
 assert.equal(decodeHolder('MTJNR 2525 M16').length,8);
 assert.equal(decodeHolder('ZZZZZ2525M16'),null);
});
test('rejects mismatched insert size, relief, shape and thickness; incomplete marking unknown',()=>{
 for(const s of ['TNMG220404-GF','TPMG160404-GF','CNMG160404-GF','TNMG160304-GF'])assert.equal(checkHolderFit(h,s).status,'incompatible',s);
 assert.equal(checkHolderFit(h,'TNMG16').status,'unknown');
 assert.equal(checkHolderFit(h,'TNMG160408').status,'geometry-match');
 assert.equal(checkHolderFit(h,'TNMG 16 04 04-GF').status,'matched');
});
