import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLabel } from '../../src/ocr/index.js';

test('brand comes from explicit text, never from grade, ranges or compatibility wording',()=>{
  assert.equal(parseLabel('TNMG160404-GF PT8020A\nVc 60–180 м/хв (M, P)').manufacturer,'');
  assert.equal(parseLabel('Виробник: Корлой\nPC9030').manufacturer,'Korloy');
  assert.equal(parseLabel('Sandvik Coromant\nИзделие CNMG120404').manufacturer,'Sandvik Coromant');
  assert.equal(parseLabel('для державок Sandvik Coromant').manufacturer,'');
  assert.equal(parseLabel('Korloy\nIscar').manufacturer,'');
});

test('ranges report native units, disallow mismatched units and preserve ambiguous groups',()=>{
  const draft = parseLabel('Vc 10–30 sfm\nFn 0,05–0,15 мм/зуб\nFz 0.03–0.05 mm/tooth\nAe: 0.2–1.5 мм\nVc: 60–180 м/хв (М, Р)\nVc: 30–50 м/хв (5)');
  assert.deepEqual(draft.candidates.map(x=>[x.field,x.unit,x.groups]),[
    ['fz','mm/tooth',[]],['ae','mm',[]],['vc','m/min',['M','P']],['vc','m/min',[]]]);
  assert.equal(draft.values.vc,undefined);
  assert.match(draft.warnings.join(' '),/единицы.*единицы.*группа ISO/u);
  assert.equal(draft.requiresConfirmation,true);
});

test('recognizes wrapped unit and does not repair clipped or letter-like numbers',()=>{
  const result=parseLabel('Fn=0,05 -0,15\nмм/об\nVc 60-18O м/хв\nFz O.08–.12\nAp 2–1 мм');
  assert.deepEqual(result.candidates.map(x=>[x.field,x.unit]),[['fn','mm/rev']]);
});

test('suggests only an exact unambiguous chipbreaker suffix and rejects truncated numeric tails',()=>{
  assert.equal(parseLabel('TNMG160404-GF').chipbreaker,'GF');
  assert.equal(parseLabel('TNMG160404-GF\nCNMG120404-FF').chipbreaker,'');
  assert.equal(parseLabel('TNMG160404').chipbreaker,'');
  assert.deepEqual(parseLabel('Vc 1-5O\nFn 0,05–0,15мм/об').values,{fn:[.05,.15]});
});

test('perspective maps all four corners and the correct projective center',async()=>{
  const {labelPerspective}=await import('../../src/ocr/index.js');
  const q=[{x:.2,y:.1},{x:.8,y:.1},{x:.9,y:.9},{x:.1,y:.9}];
  const p=labelPerspective(q);
  for(const [i,[u,v]] of [[0,0],[1,0],[1,1],[0,1]].entries()){
    assert.ok(Math.abs(p(u,v).x-q[i].x)<1e-10);
    assert.ok(Math.abs(p(u,v).y-q[i].y)<1e-10);
  }
  assert.ok(Math.abs(p(.5,.5).x-.5)<1e-10);
  assert.ok(Math.abs(p(.5,.5).y-31/70)<1e-10);
  assert.throws(()=>labelPerspective([q[0],q[2],q[1],q[3]]),RangeError);
  assert.throws(()=>labelPerspective([q[0],{x:1.1,y:0},q[2],q[3]]),RangeError);
  assert.throws(()=>labelPerspective([q[0],q[0],q[0],q[0]]),RangeError);
});
