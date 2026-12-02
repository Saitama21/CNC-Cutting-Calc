import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLabel } from '../../src/ocr/index.js';
import {validateBackup,DB_NAME,SCHEMA_VERSION,STORES,openStorage} from '../../src/storage/index.js';
const pack=data=>JSON.stringify({format:DB_NAME,version:SCHEMA_VERSION,data});
test('label recognizes decimal comma, punctuation, ISO groups and separate ranges',()=>{
  const result=parseLabel('TNMG160404-GF PT8020A\nAp 0,15 – 1,50 мм\nFn 0,05…0,15 мм/об\nVc (M, P): 60–180 м/мин\nVc (S): 30-50 м/мин');
  assert.equal(result.marking,'TNMG160404-GF');
  assert.equal(result.grade,'PT8020A');
  assert.deepEqual(result.values,{fn:[.05,.15],ap:[.15,1.5]});
  assert.deepEqual(result.groups,['M','P','S']);
  assert.equal(result.requiresConfirmation,true);
  assert.deepEqual(result.candidates.filter(c=>c.field==='vc').map(c=>[c.groups,c.min,c.max]),[[['M','P'],60,180],[['S'],30,50]]);
  assert.match(result.warnings.join(' '),/несколько диапазонов vc/);
});
test('recognizes UK, RU and EN labels, next line range and leading decimal',()=>{
  assert.deepEqual(parseLabel('Швидкість різання (Р)\n90 до 110 м/хв\nПодача на зуб .08 to .12\nГлубина резания 0,20—0,80').values,{vc:[90,110],fz:[.08,.12],ap:[.2,.8]});
  assert.deepEqual(parseLabel('ISO K cutting speed 100..150\nfeed per revolution 0.08-0.15').groups,['K']);
});
test('OCR refuses guessed numeric digits, reversed and conflicting values',()=>{
  const a=parseLabel('Vc -30—50\nFn 1.5—0.2\nFz O.1 – O.2\nAp 0.1-0.2 or 2-3\nTNMG160404-GF\nCNMG120404-FF');
  assert.equal(a.marking,'');
  assert.deepEqual(a.values,{});
  assert.equal(a.candidates.length,0);
  assert.ok(a.warnings.length>=4);
});
test('backup validates required fields, types, dates, and IDs',()=>{
  const data=validateBackup(pack({
    tools:[{id:'a',label:'TNMG',ranges:{P:{vc:[60,180],fn:[.05,.15]}}}],
    modes:[{id:'b',name:'Черновой',input:{diameter:32}}],
    photos:[{id:'e',dataURL:'data:image/png;base64,iVBORw=='}],
    profiles:[{id:'c',name:'Tengyue',mainRpm:4000}],
    settings:[{id:'d',value:true}]
  }));
  assert.deepEqual(Object.keys(data),STORES);
  assert.ok(data.tools[0].createdAt>0);
  assert.deepEqual(data.history,[]);
  assert.equal(data.photos[0].dataURL,'data:image/png;base64,iVBORw==');
});
test('backup rejects incompatible versions, duplicates, prototype keys and active content photos',()=>{
  assert.throws(()=>validateBackup('{"format":"cnc-cutting-calc","version":2,"data":{}}'),/версия/);
  assert.throws(()=>validateBackup(pack({tools:[{id:'a',label:'T'},{id:'a',label:'J'}]})),/Повторяющийся/);
  assert.throws(()=>validateBackup('{"format":"cnc-cutting-calc","version":1,"data":{"tools":[{"id":"a","label":"T","__proto__":{"polluted":true}}]}}'),/ключ/);
  assert.equal({}.polluted,undefined);
  assert.throws(()=>validateBackup(pack({photos:[{id:'a',dataURL:'data:image/svg+xml;base64,AAAA'}]})),/Неподдерживаемое фото/);
  assert.throws(()=>validateBackup(pack({tools:[{id:'a',label:'T',vcMin:180,vcMax:60}]})),/границы/);
  assert.throws(()=>validateBackup(pack({profiles:[{id:'a',name:'M',liveRpm:-1}]})),/предел/);
});
test('IndexedDB unavailability is explicit and does not substitute a volatile database',async()=>{
  await assert.rejects(openStorage({factory:null}),/не будут сохранены/);
});
test('label parser rejects corrupted insert code and binds groups after Ukrainian speed units',()=>{
  const draft=parseLabel(String.raw`THHG160404-GF
PT8C2CA
Швидкість різання:
\/с=60-180 м/хв (М, Р)
Vc=30-50 m/XB (5)`);
  assert.equal(draft.marking,'');
  assert.equal(draft.grade,'');
  assert.deepEqual(draft.values,{});
  assert.deepEqual(draft.candidates.map(x=>[x.min,x.max,x.groups]),[[60,180,['M','P']],[30,50,[]]]);
  assert.match(draft.warnings.join(' '),/Не прочитана группа ISO/);
});
