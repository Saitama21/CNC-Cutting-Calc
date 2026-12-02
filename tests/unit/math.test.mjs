import test from "node:test";
import assert from "node:assert/strict";
import {calculate,defaults,operations,rpmFor,vcFor,radialTime,externalDepth,internalDepth,threadLead} from "../../src/calculators/index.js";
const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol,()=>"Expected "+a+" ≈ "+b);
const result=q=>{const r=calculate(q);assert.ok(r.ok,r.errors.join("; "));return r;};

test("TNMG reference arithmetic is full precision",()=>{
  const r=result({}); assert.equal(Math.round(r.rpm),746);
  close(r.feedPerRev,.1); close(r.cards[2].value,.6); assert.equal(r.feedPerMinute.toFixed(1),"74.6");
  close(vcFor(rpmFor(75,32),32),75);
});
test("all 16 operations return four distinct labelled results",()=>{
  assert.equal(new Set(operations.map(o=>o.id)).size,16);
  for(const o of operations) {
    const r=result({operation:o.id,profile:{mainRpm:4000,liveRpm:7000}});
    assert.equal(r.cards.length,4);
    assert.equal(new Set(r.cards.map(c=>c.label)).size,4,o.id);
  }
});
test("longitudinal depth and axial travel are distinct",()=>{
  close(externalDepth(32,30),1);close(internalDepth(30,32),1);
  const a=result({endDiameter:30,length:25});close(a.ap,1);close(a.cards[2].value,2);close(a.timeMinutes,25/a.feedPerMinute);
  const b=result({operation:"boring",diameter:30,endDiameter:32});close(b.ap,1);close(b.referenceDiameter,32);close(b.rpm,rpmFor(75,32));
  assert.equal(calculate({endDiameter:33}).ok,false);
  assert.equal(calculate({operation:"boring",endDiameter:31}).ok,false);
});
test("drill family does not return diameter removal",()=>{
  for(const id of ["center-drill","drill","drill-enlarge","ream"]){
    const r=result({operation:id,diameter:10,length:25});assert.equal(r.cards[2].label,"Диаметр инструмента");
    close(r.timeMinutes,25/r.feedPerMinute);
    assert.equal(calculate({operation:id,mode:"G96",rpmLimit:3000}).ok,false);
  }
});
test("face, cutoff and radial grooves report radial travel/depth, not a diameter cut",()=>{
  const face=result({operation:"facing",endDiameter:0});close(face.cards[2].value,16);
  const cut=result({operation:"parting",endDiameter:10});close(cut.cards[2].value,11);
  const outside=result({operation:"groove-external",ap:1});close(outside.cards[2].value,1);
  const inside=result({operation:"groove-internal",ap:2});close(inside.cards[2].value,2);
  const grooveFace=result({operation:"groove-face",ap:3});assert.equal(grooveFace.cards[2].label,"Осевая глубина");close(grooveFace.cards[2].value,3);
  assert.equal(calculate({operation:"groove-external",ap:17}).ok,false);
});
test("CSS requires a limit, uses lowest cap, and normal G96 selects G95",()=>{
  assert.equal(calculate({mode:"G96"}).ok,false);
  assert.equal(calculate({mode:"G96",feedMode:"G94",rpmLimit:1500}).ok,false);
  const r=result({mode:"G96",diameter:10,rpmLimit:3700,profile:{mainRpm:4000,holdingRpm:1400,chuckRpm:2000,userRpm:2500}});
  close(r.rpm,1400);close(r.rpmCap,1400);close(r.cards[0].value,75);assert.equal(r.cards[0].unit,"м/мин");close(r.effectiveVc,Math.PI*14);
});
test("ideal G96 facing time integrates both sides of rpm cap without division by zero at center",()=>{
  const vc=Math.PI, cap=100, feed=.1;
  const r=result({operation:"facing",mode:"G96",diameter:20,endDiameter:0,vc,rpmLimit:cap,feed});
  close(r.timeMinutes,1.25);
  close(radialTime(0,20,vc,cap,feed),r.timeMinutes);
  close(radialTime(0,20,vc,10,feed),10);
});
test("G94/G97 uses minute input and computes implied feed per revolution",()=>{
  const r=result({feedMode:"G94",feed:90});
  close(r.feedPerMinute,90); close(r.feedPerRev,90/r.rpm);assert.equal(r.cards[1].unit,"мм/мин");
});
test("milling uses effective diameter and Z × Fz; main spindle max is not reused",()=>{
  const r=result({operation:"mill",feedMode:"G94",diameter:5,vc:100,teeth:4,fz:.05,profile:{mainRpm:1000,liveRpm:5000,chuckRpm:300}});
  close(r.rpm,5000);close(r.feedPerRev,.2);close(r.feedPerMinute,1000);
  const unknown=result({operation:"mill",diameter:5,profile:{mainRpm:1000}});
  assert.ok(unknown.rpm>1000);assert.match(unknown.warnings.join(" "),/Предел приводного инструмента неизвестен/);
  assert.equal(calculate({operation:"mill",teeth:2.5}).ok,false);
});
test("each threading operation is synchronized from lead including multiple starts",()=>{
  close(threadLead(1.5,3),4.5);
  for(const id of ["thread-external","thread-internal","tap"]){
    const r=result({operation:id,diameter:16,pitch:1.5,starts:3,feed:99});
    close(r.lead,4.5);close(r.feedPerRev,4.5);close(r.feedPerMinute,r.rpm*4.5);
    assert.equal(calculate({operation:id,feedMode:"G94"}).ok,false);
    assert.equal(calculate({operation:id,starts:1.5}).ok,false);
  }
});
test("decimal commas accepted; blanks, NaN, infinities, mixed and boolean values rejected",()=>{
  close(result({diameter:"32,0",feed:"0,1",vc:"75,0"}).rpm,746.0387957432594);
  for(const diameter of [null,"","0","-2",NaN,Infinity,"33xyz",true,"0x10","32,0.0"]){
    assert.equal(calculate({diameter}).ok,false,JSON.stringify(diameter));
  }
  assert.equal(calculate({vc:""}).ok,false);
  assert.equal(calculate({feed:""}).ok,false);
  assert.equal(calculate({rpmLimit:0}).ok,false);
  assert.equal(calculate({profile:{mainRpm:-1}}).ok,false);
});
test("manual diameter uses actual profile instead of UI slider max",()=>{
  assert.ok(result({diameter:320}).rpm>0);
  assert.equal(calculate({diameter:320,profile:{mainRpm:4000,maxWorkpieceDiameter:250}}).ok,false);
  assert.equal(calculate({operation:"boring",diameter:45,profile:{mainRpm:4000,operationMaxDiameters:{boring:40}}}).ok,false);
});
test("no unsupported manufacturer's recommendation from a successful calculation",()=>{
  assert.equal(result({}).rangeStatus,"unknown");
  assert.equal(result({ranges:{vc:[60,180],fn:[.05,.15],ap:[.15,1.5]}}).rangeStatus,"within");
  assert.equal(result({feed:.16,ranges:{vc:[60,180],fn:[.05,.15],ap:[.15,1.5]}}).rangeStatus,"outside");
  assert.equal(result({compatible:false}).rangeStatus,"incompatible");
  assert.match(result({}).warnings.at(-1),/не подтверждает безопасность/);
});

test("reaming and drilling-out can calculate stock per side without calling it turning depth",()=>{
  for(const operation of ["drill-enlarge","ream"]){
    const r=result({operation,diameter:12,preDiameter:11.6});
    assert.equal(r.cards[2].label,"Припуск на сторону");
    close(r.cards[2].value,.2);
    assert.equal(calculate({operation,diameter:12,preDiameter:12}).ok,false);
  }
});

test("extreme numerical values cannot leak nonfinite geometry, feed or time",()=>{
  assert.equal(calculate({operation:"thread-external",pitch:Number.MAX_VALUE,starts:2}).ok,false);
  assert.equal(calculate({length:Number.MAX_VALUE,feed:.000001}).ok,false);
});

test("five specification benchmarks preserve internal precision and display rounding",()=>{
  const turn1=result({operation:"turn-rough",diameter:32,vc:75,feed:.10,ap:.30});
  const turn2=result({operation:"turn-finish",diameter:40,vc:62,feed:.11,ap:.30});
  for(const [r,s,vf] of [[turn1,746,"74.6"],[turn2,493,"54.3"]]){
    assert.equal(r.programmedRpm,s);assert.equal(r.feedPerMinute.toFixed(1),vf);close(r.cards[2].value,.60);
  }
  const bore=result({operation:"boring",diameter:24,endDiameter:26,ap:null});
  close(bore.ap,1);close(bore.referenceDiameter,26);close(bore.rpm,1000*75/(Math.PI*26));
  const mill=result({operation:"mill",diameter:10,vc:100,teeth:4,fz:.03,feedMode:"G94"});
  assert.equal(mill.programmedRpm,3183);close(mill.feedPerMinute,1200/Math.PI);
  const thread=result({operation:"thread-external",diameter:16,vc:null,rpmInput:500,pitch:1.5,starts:1});
  close(thread.feedPerRev,1.5);close(thread.feedPerMinute,750);
});

test("official range compares actual capped Vc and optional Ae, not guessed values",()=>{
  const low=result({diameter:12,vc:75,profile:{mainRpm:100},ranges:{vc:[60,180]}});
  assert.equal(low.rangeStatus,"outside");assert.match(low.warnings.join(" "),/фактическая Vc/);
  for(const [ae,status] of [[null,"unknown"],[2,"within"],[3,"outside"]]){
    assert.equal(result({operation:"mill",ae,ranges:{ae:[1,2]}}).rangeStatus,status);
  }
  assert.equal(calculate({operation:"mill",ae:-1}).ok,false);
  assert.equal(result({vc:75,ranges:{vc:[-60,180]}}).rangeStatus,"unknown");
  assert.equal(result({operation:"boring",diameter:24,endDiameter:24.3,ranges:{ap:[.15,1.5]}}).rangeStatus,"within");
  assert.equal(result({diameter:32,endDiameter:31.4,ranges:{ap:[.1,.3]}}).rangeStatus,"within");
});

test("final diameter and numerical safety checks apply only to relevant operation inputs",()=>{
  assert.equal(calculate({operation:"boring",diameter:24,endDiameter:26,profile:{mainRpm:4000,diameterMax:25}}).ok,false);
  assert.equal(calculate({operation:"groove-internal",diameter:24,ap:1,profile:{mainRpm:4000,maxWorkpieceDiameter:25}}).ok,false);
  assert.equal(calculate({operation:"mill",profile:{mainRpm:4000,liveTool:false}}).ok,false);
  assert.ok(result({operation:"drill",endDiameter:"stale unrelated value"}).ok);
  assert.equal(result({operation:"facing",mode:"G96",rpmLimit:2000,length:12}).timeMinutes,null);
  close(result({diameter:"32,",vc:"75.",feed:".1"}).rpm,rpmFor(75,32));
});

test("G97 copy suggestion cannot round above fractional cap",()=>{
  const a=result({rpmInput:750,vc:null,profile:{mainRpm:749.9}});
  close(a.rpm,749.9);assert.equal(a.programmedRpm,749);
  const b=result({rpmInput:.4,vc:null});assert.equal(b.programmedRpm,null);
  assert.equal(calculate({rpmInput:0,vc:null}).ok,false);
  const c=result({mode:"G96",rpmLimit:2000,vc:75,rpmInput:134});close(c.rpm,rpmFor(75,32));
});

test("effective Ap is shared with geometry and insert limits in G97 and G96",()=>{
  for(const mode of ["G97","G96"]){
    const q={mode,rpmLimit:3000,diameter:42.5,ap:.3,ranges:{ap:[.15,1]}};
    const derived=result({...q,endDiameter:40});
    assert.equal(derived.ap,1.25);
    assert.equal(derived.apFromEndDiameter,true);
    assert.equal(derived.cards[2].value,2.5);
    assert.equal(derived.rangeStatus,"outside");
    const manual=result({...q,endDiameter:null});
    assert.equal(manual.ap,.3);
    assert.equal(manual.apFromEndDiameter,false);
    assert.equal(manual.cards[2].value,.6);
    assert.equal(manual.rangeStatus,"within");
  }
  const boring=result({operation:"boring",diameter:20,endDiameter:"23,0",ap:.3});
  assert.equal(boring.ap,1.5);
  assert.equal(boring.apFromEndDiameter,true);
  assert.equal(boring.cards[2].value,3);
});

test("end diameter validation is shared without making radial travel an Ap",async()=>{
  const {resolveEndDiameter}=await import("../../src/calculators/index.js");
  for(const operation of operations.map(o=>o.id)){
    const supports=["turn-rough","turn-finish","boring","facing","parting"].includes(operation);
    const derive=["turn-rough","turn-finish","boring"].includes(operation);
    const q={operation,diameter:20,ap:.3,endDiameter:operation==="boring"?23:18};
    const v=resolveEndDiameter(q);
    assert.equal(v.error,null);
    assert.equal(v.ap!==null,derive);
    assert.equal(v.endDiameter!==null,supports);
    assert.equal(Boolean(resolveEndDiameter({...q,endDiameter:"not numeric"}).error),supports);
  }
  for(const endDiameter of [0,-1,20,22])assert.ok(resolveEndDiameter({operation:"turn-finish",diameter:20,endDiameter}).error);
  for(const operation of ["facing","parting"]){
    assert.equal(resolveEndDiameter({operation,diameter:20,endDiameter:0}).error,null);
    assert.ok(resolveEndDiameter({operation,diameter:20,endDiameter:20}).error);
  }
  assert.ok(resolveEndDiameter({operation:"boring",diameter:20,endDiameter:23,profile:{diameterMax:22}}).error);
});
