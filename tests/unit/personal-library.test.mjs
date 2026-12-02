import test from 'node:test';
import assert from 'node:assert/strict';
import {DB_NAME,DB_VERSION,validateBackup} from '../../src/storage/index.js';
import {TOOL_CATEGORIES,categorizeTool,searchMyTools,prepareToolRecord,reviseSavedMode} from '../../src/screens/library.js';
const rec={id:'w1',label:'TNMG-160404 GF',type:'turning',favorite:true,compatibility:'MTJNR 2525 M 16',manufacturer:'Mitsubishi',grade:'PT8020A'};
test('12 unique inventory categories and legacy tools remain discoverable',()=>{
 assert.equal(TOOL_CATEGORIES.length,12);
 assert.equal(new Set(TOOL_CATEGORIES.map(x=>x.id)).size,12);
 assert.equal(categorizeTool(rec).id,'insert');
 assert.equal(categorizeTool({type:'drilling'}).id,'drill');
 assert.equal(categorizeTool({type:'drilling',category:'reamer'}).id,'reamer');
 assert.deepEqual(searchMyTools([rec],{query:'tnmg160404gf'}),[rec]);
 assert.deepEqual(searchMyTools([rec],{query:'Mtjnr2525m-16',favorite:true,category:'insert'}),[rec]);
 assert.deepEqual(searchMyTools([rec],{query:'PT 8020 A',category:'mill'}),[]);
});
test('positions, cut bands, numeric inputs and aliases validated without trusting user ranges',()=>{
 const input={label:'D10',category:'mill',turretSlot:'15',diameter:'10,5',teeth:'4',rangeGroup:'M',vcMin:'100',vcMax:'120',aeMin:'0,2',aeMax:'0,7',checkedModeIds:['m1','m1']};
 const saved=prepareToolRecord(input,{}, {turret:15});
 assert.equal(saved.diameter,10.5);
 assert.equal(saved.favorite,false);
 assert.equal(saved.status,'user-entered');
 assert.equal(saved.type,'milling');
 assert.deepEqual(saved.ranges.M,{vc:[100,120],ae:[.2,.7]});
 assert.deepEqual(saved.checkedModeIds,['m1']);
 assert.throws(()=>prepareToolRecord({...input,turretSlot:'16'},{},{turret:15}),/позицию/);
 assert.throws(()=>prepareToolRecord({...input,teeth:'2.5'}),/зубьев/);
 assert.throws(()=>prepareToolRecord({...input,vcMax:'80'}),/границы/);
 assert.throws(()=>prepareToolRecord({...input,aeMax:''}),/границы/);
});
test('editing same family keeps range evidence; switching family clears old assumptions',()=>{
 const old={...rec,ranges:{P:{vc:[60,180]}}};
 assert.deepEqual(prepareToolRecord({label:'T',category:'insert'},old).ranges,old.ranges);
 assert.deepEqual(prepareToolRecord({label:'T',category:'insert',insertOperation:'milling'},old).ranges,{});
 const milling=prepareToolRecord({label:'T',category:'insert',insertOperation:'milling'});
 assert.equal(milling.type,'milling');
 assert.equal(milling.category,'insert');
});
test('v1 backup accepted under the additive IndexedDB v2 upgrade; references validated',()=>{
 assert.equal(DB_VERSION,2);
 const backup=(tool)=>JSON.stringify({format:DB_NAME,version:1,data:{tools:[tool]}});
 assert.equal(validateBackup(backup(rec)).tools[0].id,rec.id);
 assert.throws(()=>validateBackup(backup({...rec,checkedModeIds:['__proto__']})),/ссылки/);
 assert.throws(()=>validateBackup(backup({...rec,packagingPhotoId:'https://example.com/'})),/ссылка/);
 assert.throws(()=>validateBackup(backup({...rec,turretSlot:1.5})),/положительным целым/);
});

test('saved mode edits do not transfer machine-verified evidence to different inputs',()=>{
 const prior={id:'mode-old',name:'Проверен',input:{feed:.11,profile:{mainRpm:4000},diameter:40},tags:['Проверен на станке'],photoId:'pic',resultNotes:'Стружка дробится'};
 const same=reviseSavedMode(prior,{input:{diameter:40,profile:{mainRpm:4000},feed:.11}});
 assert.equal(same.photoId,'pic');
 assert.equal(same.id,'mode-old');
 const changed=reviseSavedMode(prior,{input:{...prior.input,feed:.15},duplicate:true});
 assert.equal(changed.id,undefined);
 assert.deepEqual(changed.tags,[]);
 assert.equal(changed.photoId,null);
 assert.equal(changed.resultNotes,'');
});
