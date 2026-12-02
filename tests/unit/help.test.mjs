import assert from 'node:assert/strict';
import {test} from 'node:test';
import {helpContent,helpModel} from '../../src/help/index.js';
import {defaults,operations} from '../../src/calculators/operations.js';
const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('help diameter sample doubles D without mutating the actual calculator input',()=>{
 const original={...defaults,profile:{...defaults.profile}}, a=helpModel('rpm',original,32), b=helpModel('rpm',original,64);
 approx(a.theoretical/b.theoretical,2);approx(a.effective,75);
 assert.equal(original.diameter,32);
});
test('G96 clamps RPM, shows lower effective speed and uses the actual spindle',()=>{
 const a=helpModel('rpmLimit',{...defaults,diameter:10,mode:'G96',rpmLimit:900},500);
 approx(a.n,500);approx(a.effective,Math.PI*5);
 const b=helpModel('diameter',{...defaults,operation:'mill',profile:{mainRpm:1000},vc:100},10);
 assert.equal(b.cap,null);approx(b.theoretical,10000/Math.PI);
});
test('unit model differentiates Fn, Fz, G94, lead and longitudinal removal',()=>{
 const a=helpModel('deltaDiameter',defaults,.3);approx(a.delta,.6);
 const b=helpModel('vf',{...defaults,operation:'mill',diameter:10,vc:100,teeth:4,fz:.03});
 approx(b.vf,1200/Math.PI);assert.equal(b.delta,null);
 const c=helpModel('threadLead',{...defaults,operation:'thread-external',starts:2,pitch:1.5,rpmInput:500});
 approx(c.lead,3);approx(c.vf,1500);assert.equal(c.delta,null);
 assert.equal(helpModel('vf',{...defaults,feedMode:'G94',feed:105}).vf,105);
 assert.equal(helpModel('travel',{...defaults,operation:'facing'}).delta,null);
});
class Node {
 constructor(tag){this.tag=tag;this.attrs={};this.children=[];this.listeners={};this.style={}}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=nodes}
 setAttribute(k,v){this.attrs[k]=String(v)}
 addEventListener(k,v){this.listeners[k]=v}
}
const dig=(n,tag)=>[n,...n.children.flatMap(x=>dig(x,tag))].filter(x=>x.tag===tag);
const build=(key,params)=>{
 global.document={createElement:tag=>new Node(tag),createElementNS:(ns,tag)=>new Node(tag),createTextNode:text=>Object.assign(new Node('#text'),{textContent:text}),createDocumentFragment:()=>new Node('#fragment')};
 try{return helpContent(key,params)}finally{ }
};
const geometry=svg=>JSON.stringify(svg.children.filter(x=>x.tag!=='text').map(x=>[x.tag,x.attrs]));
test('separate operation geometry and help text for all operations, SVG has accessible name',()=>{
 const samples=new Map();
 for(const op of operations){
  const {content}=build('result',{...defaults,operation:op.id});
  const [svg]=dig(content,'svg');
  assert.match(svg.attrs['aria-label'],/ — /);
  assert.equal(dig(content,'p').length,6);
  assert.equal(dig(content,'a').length,2);
  samples.set(op.id,geometry(svg));
 }
 assert.equal(new Set(['turn-rough','boring','facing','parting','groove-face','groove-internal','drill','mill','tap'].map(k=>samples.get(k))).size,9);
 delete global.document;
});
test('interactive geometries change on calculator-independent sample values',()=>{
 for(const [key,op,n] of [['diameter','turn-rough',54],['vc','turn-rough',100],['feed','turn-rough',.18],['fz','mill',.12],['ap','turn-rough',1.8],['ap','boring',1.4],['ae','mill',4],['width','groove-external',4],['endDiameter','facing',10],['length','drill',8],['pitch','thread-external',3]]){
  const {content}=build(key,{...defaults,operation:op,ae:1,length:16,endDiameter:20});
  const [svg]=dig(content,'svg'),[input]=dig(content,'input'),before=geometry(svg);
  input.value=String(n);input.listeners.input();
  assert.notEqual(geometry(svg),before,key+' / '+op);
 }
 delete global.document;
});
