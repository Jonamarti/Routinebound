import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initial,load,step} from '../web/engine.mjs';
import {formatEuros} from '../web/domain/economy.mjs';
import {initialCamera,cameraAt,zoomCamera,panCamera,centerCamera,cameraTransform,zoomAround} from '../web/ui/map-camera.mjs';
import {world} from '../web/world.mjs';
import {hourlyTemplatePrefix,hourlyDebugTemplatePrefix,minuteTemplatePrefix,hybridPilotTemplatePrefix} from '../web/application/routine-templates.mjs';

// Minimal DOM contract harness; executes the real browser adapter, not a copy.
// Real-browser layout, focus semantics and accessibility still require E2E.
class Element {
 constructor(tag,doc){this.tagName=tag;this.doc=doc;this.children=[];this.attrs=new Map();this.style={};this.hidden=false;this.disabled=false;this._text='';this.id='';this.value='';this.className='';this.listeners=new Map();this.captured=new Set();this.classList={add:n=>{this.className+=' '+n}}}
 addEventListener(type,fn){const listeners=this.listeners.get(type)??[];listeners.push(fn);this.listeners.set(type,listeners)}
 getBoundingClientRect(){return {left:0,top:0,width:400,height:300}}
 setPointerCapture(id){this.captured.add(id)}
 emit(type,data={}){const e={target:this,pointerType:'mouse',pointerId:1,button:0,detail:1,clientX:200,clientY:150,defaultPrevented:false,stopped:false,...data,preventDefault(){this.defaultPrevented=true},stopImmediatePropagation(){this.stopped=true}};for(const fn of this.listeners.get(type)??[]){fn(e);if(e.stopped)break}return e}
 get textContent(){return this._text+this.children.map(n=>typeof n==='string'?n:n.textContent).join('')}
 set textContent(v){this._text=String(v);this.children=[]}
 append(...nodes){this.children.push(...nodes)}
 prepend(...nodes){this.children.unshift(...nodes)}
 replaceChildren(...nodes){this.children=[];this._text='';this.append(...nodes)}
 setAttribute(k,v){this.attrs.set(k,String(v))}
 removeAttribute(k){this.attrs.delete(k)}
 getAttribute(k){return this.attrs.get(k)??null}
 contains(n){return this===n||this.children.some(c=>c?.contains?.(n))}
 focus(){this.doc.activeElement=this}
 click(){if(!this.disabled){this.focus();this.onclick?.()}}
}
const html=readFileSync(new URL('../web/hourly.html',import.meta.url),'utf8');
const views=['world','profile','contacts','routine','economy','journal','settings'];
let serial=0;
async function session(start=initial(),{debug=false,entries=[],failWrite=()=>false,confirm=()=>true}={}){
 const old={document:globalThis.document,location:globalThis.location,localStorage:globalThis.localStorage,confirm:globalThis.confirm,window:globalThis.window};
 function find(n,predicate){if(!n||typeof n!=='object')return null;if(predicate(n))return n;for(const c of n.children){const f=find(c,predicate);if(f)return f}return null}
 const doc={activeElement:null,createElement(tag){return new Element(tag,this)},getElementById(id){return find(this.body,n=>n.id===id)},
  querySelector(selector){return find(this.body,n=>selector.startsWith('.')?(n.getAttribute('class')??'').split(/\s+/).includes(selector.slice(1)):n.tagName===selector)},addEventListener(){}};
 doc.body=doc.createElement('body');const stack=[doc.body];const voids=new Set(['meta','link','img','br','input','hr']);
 for(const m of html.matchAll(/<\/?([a-z][\w-]*)([^>]*)>/gi)){
  const [whole,tag,attributes]=m;if(tag==='html'||tag==='head'||tag==='body')continue;
  if(whole.startsWith('</')){if(stack.at(-1)?.tagName===tag)stack.pop();continue}
  const n=doc.createElement(tag);for(const a of attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)){if(a[1]==='id')n.id=a[2];else if(a[1]==='hidden')n.hidden=true;else n.setAttribute(a[1],a[2]??'')};stack.at(-1).append(n);if(!voids.has(tag))stack.push(n);
 }
 const saveKey=debug?'routinebound-debug-v1':'routinebound-v1',data=new Map([[saveKey,JSON.stringify(start)],...entries]),win={};
 Object.assign(globalThis,{document:doc,window:win,location:{search:debug?'?debug=1':''},
  localStorage:{get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,
   setItem(k,v){if(failWrite(k))throw Error('quota');data.set(k,v)},removeItem:k=>data.delete(k)},confirm});
 try{await import('../web/app.mjs?test='+serial++);return {get:id=>doc.getElementById(id),doc,data,saveKey,api:win.RoutineboundDebug,state:()=>load(data.get(saveKey)),close:()=>{for(const [k,v] of Object.entries(old)){if(v===undefined)delete globalThis[k];else globalThis[k]=v}}}}catch(e){for(const [k,v] of Object.entries(old)){if(v===undefined)delete globalThis[k];else globalThis[k]=v}throw e}
}
test('HTML declares unique IDs, all views and persistent clock/event controls',()=>{
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
 for(const v of views){assert.ok(ids.includes('tab-'+v));assert.ok(ids.includes('view-'+v));assert.ok(html.includes('aria-controls="view-'+v+'"'))}
 const hud=html.slice(html.indexOf('class="panel hud"'),html.indexOf('<nav'));
 for(const id of ['stats','hour','day','week','auto','urgent','warning','event'])assert.ok(hud.includes('id="'+id+'"'),id);
});
test('all seven views navigate without altering state and exactly one is visible',async()=>{
 const x=await session();try{const before=x.state();for(const view of views){x.get('tab-'+view).click();for(const other of views){assert.equal(x.get('view-'+other).hidden,view!==other);assert.equal(x.get('tab-'+other).getAttribute('aria-current'),view===other?'page':null)}assert.deepEqual(x.state(),before)}}finally{x.close()}
});
test('contact opens and returns with focus; details survive navigation and time',async()=>{
 const x=await session();try{x.get('tab-contacts').click();x.get('contact-f').click();assert.equal(x.get('contacts').hidden,true);assert.match(x.get('contact-info').textContent,/Sara/);assert.equal(x.doc.activeElement.id,'contact-back');x.get('tab-world').click();x.get('hour').click();x.get('tab-contacts').click();assert.match(x.get('contact-info').textContent,/Sara/);x.get('contact-back').click();assert.equal(x.get('contacts').hidden,false);assert.equal(x.doc.activeElement.id,'contact-f')}finally{x.close()}
});
test('daily agenda and hourly editor use normal commands and persist edits',async()=>{
 const x=await session();try{x.get('tab-routine').click();assert.ok(x.get('agenda').children.length<24);const day=1,slot=8;x.get('routine-day-'+day).click();const select=x.get('routine-slot-'+slot);select.focus();select.value='rest';select.onchange();assert.equal(x.state().week[day][slot],'rest');assert.equal(x.state().hour,0);assert.equal(x.doc.activeElement.id,'routine-slot-'+slot);assert.match(x.get('agenda').textContent,/Descansar/);x.get('tab-world').click();x.get('tab-routine').click();assert.equal(x.get('routine-slot-'+slot).value,'rest')}finally{x.close()}
});
test('critical alerts and event decisions remain accessible outside world view',async()=>{
 let start=initial();start.place='school';start.skills.coding=4.9;start.memory.coding=4.9;start=step(start,'study');start.hydration=5;assert.ok(start.event);
 const x=await session(start);try{x.get('tab-profile').click();assert.equal(x.get('urgent').hidden,false);assert.match(x.get('urgent').textContent,/Hidratación/);assert.equal(x.get('week').disabled,true);const reject=x.get('event').children[0].children.find(n=>n.textContent==='Rechazar');assert.ok(reject);reject.click();assert.equal(x.state().event,null);assert.equal(x.state().hour,start.hour);assert.equal(x.get('week').disabled,false);assert.equal(x.get('view-profile').hidden,false)}finally{x.close()}
});
test('world actions, global advance and economy remain synchronized with saved state',async()=>{
 const x=await session();try{x.get('place-gym').click();x.get('go-destination').click();assert.equal(x.state().place,'gym');assert.equal(x.state().hour,1);x.get('action-train').click();assert.equal(x.state().hour,2);x.get('tab-economy').click();assert.ok(x.get('economy-info').textContent.includes(formatEuros(x.state().moneyCents)+' €'));x.get('hour').click();assert.equal(x.state().hour,3);x.get('tab-journal').click();assert.ok(x.get('log').children.length>0)}finally{x.close()}
});

test('cent-accurate HUD, prices and affordability at the exact boundary',async()=>{
 for(const [balance,disabled] of [['299',true],['300',false],['301',false]]){
  const x=await session({...initial(),moneyCents:balance});
  try{assert.ok(x.get('stats').textContent.includes(formatEuros(balance)+' €'));assert.equal(x.get('action-eat').disabled,disabled);assert.match(x.get('action-eat').textContent,/3,00 €/);
   if(!disabled){x.get('action-eat').click();assert.equal(x.state().moneyCents,(BigInt(balance)-300n).toString());assert.ok(x.get('stats').textContent.includes(formatEuros(x.state().moneyCents)+' €'))}
  }finally{x.close()}
 }
});
test('pending opportunity keeps exact affordability and one settlement outside map',async()=>{
 for(const balance of ['999','1000','1001']){
  let s=initial();s.place='school';s.skills.coding=4.9;s.memory.coding=4.9;s=step(s,'study');s.moneyCents=balance;
  const x=await session(s);try{x.get('tab-economy').click();const accept=x.get('event').children[0].children.find(n=>n.textContent==='Aceptar');assert.ok(accept);assert.equal(accept.disabled,balance==='999');assert.match(x.get('event').textContent,/10,00 €/);
   if(!accept.disabled){accept.click();assert.equal(x.state().event,null);assert.equal(x.state().moneyCents,(BigInt(balance)-1000n).toString());assert.equal(x.state().hour,s.hour)}
  }finally{x.close()}
 }
});

test('domestic laboratory last action renders without breaking the HUD',async()=>{
 const {initializeDomestic}=await import('../web/domain/domestic.mjs');
 const {executeCommand}=await import('../web/application/commands.mjs');
 const start={...initial('basic'),place:'work',domestic:initializeDomestic(0)};
 const result=executeCommand(start,{type:'domestic.buy',product:'rice',quantity:1});
 assert.ok(result.ok,result.error);const x=await session(result.state);
 try{assert.match(x.get('last').textContent,/Comprar provisiones/);x.get('hour').click();assert.equal(x.state().hour,2)}finally{x.close()}
});

test('camera is bounded, pure, and does not expose map outside its scene',()=>{
 const a=initialCamera();assert.deepEqual(a,{zoom:1,x:0,y:0});
 assert.deepEqual(panCamera(a,100,-100),a);assert.deepEqual(a,initialCamera());
 const b=zoomCamera(a,10);assert.equal(b.zoom,3);
 assert.deepEqual(panCamera(b,500,-500),{zoom:3,x:100,y:-100});
 assert.deepEqual(cameraAt(NaN,Infinity,-Infinity),a);
 for(const place of world.places){const c=centerCamera(b,place);assert.ok(Math.abs(c.x)<=100&&Math.abs(c.y)<=100);assert.ok(cameraTransform(c).endsWith('scale(3)'))}
 assert.deepEqual(zoomCamera(panCamera(b,40,40),-10),a);
});
test('map camera, detail level and navigation never consume game time or mutate save',async()=>{
 const x=await session();try{
  const before=x.state();assert.equal(x.get('map-zoom').textContent,'100 %');
  assert.equal(x.get('map-minus').disabled,true);x.get('map-plus').click();x.get('map-plus').click();
  assert.equal(x.get('map-zoom').textContent,'200 %');assert.equal(x.get('map').getAttribute('data-detail'),'near');
  x.get('map-left').click();x.get('map-center').click();
  assert.deepEqual(x.state(),before);x.get('tab-profile').click();x.get('tab-world').click();
  assert.equal(x.get('map-zoom').textContent,'200 %');assert.equal(x.get('map-scene').children.length,world.places.length);
  x.get('map-minus').click();assert.equal(x.get('map').getAttribute('data-detail'),'district');assert.deepEqual(x.state(),before);
 }finally{x.close()}
});
test('map destination fallback uses normal movement and updates only one current marker',async()=>{
 const x=await session();try{
  assert.equal(x.get('place-home').getAttribute('aria-current'),'location');
  x.get('destination').value='gym';x.get('destination').onchange();x.get('go-destination').click();
  assert.equal(x.state().hour,1);assert.equal(x.state().place,'gym');
  assert.equal(x.get('place-gym').getAttribute('aria-current'),'location');assert.equal(x.get('place-home').getAttribute('aria-current'),null);
  assert.match(x.get('world-location').textContent,/Dojo/);assert.equal(x.get('world-needs').children.length,6);
  assert.equal(x.get('world-next').children.length,3);x.get('view-agenda').click();assert.equal(x.get('view-routine').hidden,false);assert.equal(x.state().hour,1)
 }finally{x.close()}
});
test('compact HUD displays only three state groups, with map details outside it',async()=>{
 const x=await session();try{
  assert.equal(x.get('stats').children[0].children.length,3);
  assert.ok(x.get('view-world').contains(x.get('last')));
  assert.ok(x.get('view-world').contains(x.get('world-needs')));
  assert.match(x.get('world-next').textContent,/Ahora \(plan\)/);
  assert.ok(!x.get('view-world').contains(x.get('event')));
 }finally{x.close()}
});
test('map assets reuse vector components, with detail isolated from domain state',()=>{
 const map=readFileSync(new URL('../web/city.svg',import.meta.url),'utf8');
 const details=readFileSync(new URL('../web/city-detail.svg',import.meta.url),'utf8');
 assert.ok(map.includes('viewBox="0 0 900 600"'));assert.ok(details.includes('viewBox="0 0 900 600"'));
 for(const id of ['apartment','shop','dojo','civic','tree','bench','lamp','crosswalk']){assert.ok(map.includes('id="'+id+'"'));assert.ok(map.includes('href="#'+id+'"'))}
});

test('selecting a marker only inspects the place; an explicit move consumes one hour',async()=>{
 const x=await session();try{
  const before=x.state();assert.equal(x.get('go-destination').disabled,true);
  x.get('place-gym').click();assert.deepEqual(x.state(),before);assert.equal(x.get('selected-name').textContent,'Dojo');
  assert.equal(x.get('place-gym').getAttribute('aria-pressed'),'true');assert.equal(x.get('place-home').getAttribute('aria-current'),'location');
  assert.equal(x.get('go-destination').disabled,false);x.get('go-destination').click();
  assert.equal(x.state().hour,before.hour+1);assert.equal(x.state().place,'gym');assert.equal(x.get('go-destination').disabled,true)
 }finally{x.close()}
});
test('pending events still allow place inspection but block confirmation',async()=>{
 let start=initial();start.place='school';start.skills.coding=4.9;start.memory.coding=4.9;start=step(start,'study');assert.ok(start.event);
 const x=await session(start);try{
  const before=x.state();x.get('place-home').click();assert.match(x.get('selected-facts').textContent,/20 viviendas/);
  assert.equal(x.get('go-destination').disabled,true);x.get('go-destination').click();assert.deepEqual(x.state(),before)
 }finally{x.close()}
});
test('anchored zoom keeps a scene point stationary or tracks a moving midpoint',()=>{
 const c=cameraAt(2,10,-10),from={x:65,y:40},to={x:70,y:50};
 const next=zoomAround(c,2.5,from,to);
 for(const axis of ['x','y'])assert.ok(Math.abs((from[axis]-50-c[axis])/c.zoom-(to[axis]-50-next[axis])/next.zoom)<1e-10);
 assert.deepEqual(zoomAround(c,0,from),initialCamera());
});
test('wheel zoom is anchored and does not intercept controls or browser shortcuts',async()=>{
 const x=await session();try{
  const frame=x.get('map'),scene=x.get('map-scene'),before=x.state();
  const e=frame.emit('wheel',{target:scene,clientX:300,clientY:150,deltaY:-100});
  assert.equal(e.defaultPrevented,true);assert.equal(x.get('map-zoom').textContent,'125 %');assert.equal(scene.style.transform,'translate(-6.25%, 0%) scale(1.25)');
  for(const data of [{target:x.get('map-plus'),deltaY:-100},{target:scene,deltaY:-100,ctrlKey:true},{target:scene,deltaY:-100,metaKey:true}])assert.equal(frame.emit('wheel',data).defaultPrevented,false);
  assert.equal(x.get('map-zoom').textContent,'125 %');assert.deepEqual(x.state(),before)
 }finally{x.close()}
});
test('drag suppresses accidental pointer clicks but leaves keyboard activation available',async()=>{
 const x=await session();try{
  const frame=x.get('map'),scene=x.get('map-scene'),marker=x.get('place-gym'),before=x.state();
  x.get('map-plus').click();frame.emit('pointerdown',{target:marker,clientX:200,clientY:150});
  assert.equal(frame.emit('pointermove',{target:marker,clientX:203,clientY:150}).defaultPrevented,false);
  assert.equal(frame.emit('pointermove',{target:marker,clientX:240,clientY:150}).defaultPrevented,true);
  assert.ok(frame.captured.has(1));assert.equal(scene.style.transform,'translate(10%, 0%) scale(1.5)');
  frame.emit('pointerup');assert.equal(frame.emit('click',{target:marker,detail:0}).stopped,false);
  assert.equal(frame.emit('click',{target:marker,detail:1}).stopped,true);
  frame.emit('pointerdown',{target:marker});frame.emit('pointerup',{target:marker});
  assert.equal(frame.emit('click',{target:marker,detail:1}).stopped,false);assert.deepEqual(x.state(),before)
 }finally{x.close()}
});
test('two-touch pinch scales around midpoint and releases without leaving a stuck gesture',async()=>{
 const x=await session();try{
  const frame=x.get('map'),scene=x.get('map-scene'),before=x.state();
  const touch=(type,pointerId,clientX,extra={})=>frame.emit(type,{target:scene,pointerId,pointerType:'touch',clientX,clientY:150,...extra});
  touch('pointerdown',1,150);touch('pointerdown',2,250);touch('pointermove',1,100);touch('pointermove',2,300);
  assert.equal(x.get('map-zoom').textContent,'200 %');assert.equal(scene.style.transform,'translate(0%, 0%) scale(2)');
  touch('pointercancel',1,100);touch('pointerup',2,300);touch('pointerdown',3,200);touch('pointerup',3,200);
  assert.equal(frame.emit('click',{target:scene}).stopped,false);assert.deepEqual(x.state(),before)
 }finally{x.close()}
});

const templateWeek=id=>Array.from({length:7},()=>Array(24).fill(id));
const templateBytes=(id,name,week)=>JSON.stringify({version:1,id,name,week});
function openHourlyTemplate(x,index=0){
 const row=x.get('m-template-list').children[index];
 const open=row.children.find(n=>n.textContent==='Aplicar ahora');assert(open);open.onclick();
 return {row,confirm:row.children.find(n=>n.textContent==='Confirmar aplicación'),cancel:row.children.find(n=>n.textContent==='Cancelar')};
}
test('hourly template UI previews, alternates and durably applies weeks without consuming time or mutating copies',async()=>{
 const start={...initial('basic'),hour:83};
 const a=templateBytes('a','A descanso',templateWeek('rest')),b=templateBytes('b','B estudio',templateWeek('study'));
 const x=await session(start,{entries:[[hourlyTemplatePrefix+'a',a],[hourlyTemplatePrefix+'b',b],
  [minuteTemplatePrefix+'other',a],[hybridPilotTemplatePrefix+'other',b],[hourlyDebugTemplatePrefix+'other',a],['routinebound-debug-v1','debug-sentinel']]});
 try{
  x.get('tab-routine').click();assert.equal(x.get('m-template-list').children.length,2);
  const bytes=new Map(x.data),p=openHourlyTemplate(x);assert(p.confirm);assert.equal(x.doc.activeElement,p.cancel);
  p.cancel.onclick();assert.deepEqual(x.data,bytes);
  openHourlyTemplate(x).confirm.onclick();
  assert.deepEqual(x.state(),{...start,week:templateWeek('rest')});
  assert.match(x.get('m-template-status').textContent,/Rutina aplicada y partida guardada/);
  openHourlyTemplate(x,1).confirm.onclick();
  assert.deepEqual(x.state(),{...start,week:templateWeek('study')});
  bytes.set(x.saveKey,x.data.get(x.saveKey));assert.deepEqual(x.data,bytes);
  assert.match(x.get('routine-summary').textContent,/Estudiar programación/);
 }finally{x.close()}
});
test('hourly template save failure is atomic; a later tick invalidates the outstanding confirmation',async()=>{
 let fail=false;
 const a=templateBytes('a','A descanso',templateWeek('rest')),x=await session(initial('basic'),{entries:[[hourlyTemplatePrefix+'a',a]],failWrite:k=>fail&&k==='routinebound-v1'});
 try{
  x.get('tab-routine').click();const before=new Map(x.data),p=openHourlyTemplate(x);
  fail=true;p.confirm.onclick();assert.deepEqual(x.data,before);assert.match(x.get('m-template-status').textContent,/No se pudo guardar/);
  fail=false;p.confirm.onclick();assert.deepEqual(x.state().week,templateWeek('rest'));
  const original=templateBytes('a','A descanso',templateWeek('study'));x.data.set(hourlyTemplatePrefix+'a',original);
  // Refresh the list through an explicit transfer-independent capture.
  x.get('m-template-name').value='Z copia';
  x.get('m-template-form').onsubmit({preventDefault(){}});
  const q=openHourlyTemplate(x);assert(q.confirm);x.get('hour').click();
  const after=new Map(x.data);q.confirm.onclick();assert.deepEqual(x.data,after);
  assert.match(x.get('m-template-status').textContent,/cambió desde/);
 }finally{x.close()}
});
test('hourly debug mounts in the HUD; console and UI use the isolated application command and undo',async()=>{
 const start={...initial('basic'),hour:83},a=templateBytes('a','A descanso',templateWeek('rest')),b=templateBytes('b','B estudio',templateWeek('study'));
 const x=await session(start,{debug:true,entries:[[hourlyDebugTemplatePrefix+'a',a],[hourlyDebugTemplatePrefix+'b',b],
  [hourlyTemplatePrefix+'normal',a],['routinebound-v1','normal-sentinel'],[minuteTemplatePrefix+'other',b]]});
 try{
  assert(x.api);assert.deepEqual(x.api.execute('routine.list').result,[{id:'a',name:'A descanso'},{id:'b',name:'B estudio'}]);
  assert.equal(x.api.execute('routine.applyWeek normal').ok,false);
  const before=new Map(x.data),r=x.api.execute('routine.applyWeek a');assert(r.ok,r.error);
  assert.equal(r.result.advancedHours,0);assert.deepEqual(x.state(),{...start,week:templateWeek('rest')});
  assert.equal(x.api.report().trace.at(-1).command,'routine.applyWeek');
  assert(x.api.execute('debug.undo').ok);assert.deepEqual(x.state(),start);
  x.get('tab-routine').click();assert.equal(x.get('m-template-list').children.length,2);
  openHourlyTemplate(x,1).confirm.onclick();
  assert.deepEqual(x.state(),{...start,week:templateWeek('study')});
  assert.equal(x.api.report().trace.at(-1).command,'routine.applyWeek');
  before.set(x.saveKey,x.data.get(x.saveKey));assert.deepEqual(x.data,before);
 }finally{x.close()}
});
test('a stale external hourly checkpoint cannot be overwritten by template confirmation',async()=>{
 const a=templateBytes('a','A descanso',templateWeek('rest')),x=await session(initial('basic'),{entries:[[hourlyTemplatePrefix+'a',a]]});
 try{
  x.get('tab-routine').click();const p=openHourlyTemplate(x);
  x.data.set(x.saveKey,JSON.stringify({...initial('basic'),hour:4}));
  const bytes=new Map(x.data);p.confirm.onclick();assert.deepEqual(x.data,bytes);
  assert.match(x.get('m-template-status').textContent,/guardado cambió/);
 }finally{x.close()}
});

function openHourlySchedule(x,index=0){
 const row=x.get('m-template-list').children[index];
 const open=row.children.find(n=>n.textContent==='Programar próximo lunes');assert(open);open.onclick();
 return {row,confirm:row.children.find(n=>n.textContent==='Confirmar programación'),cancel:row.children.find(n=>n.textContent==='Cancelar')};
}
test('hourly UI schedules a detached week, survives reload and applies at the next Monday',async()=>{
 const start={...initial('basic'),hour:143,week:templateWeek('rest')},week=templateWeek('water');
 const key=hourlyTemplatePrefix+'a',bytes=templateBytes('a','Nueva semana',week);
 let x=await session(start,{entries:[[key,bytes],['routinebound-debug-v1','debug-sentinel'],[hourlyDebugTemplatePrefix+'a',bytes]]});
 try{
  x.get('tab-routine').click();const original=new Map(x.data),p=openHourlySchedule(x);
  assert(p.confirm);assert.match(p.row.children[0].textContent,/lunes 2030-01-07 a las 00:00/);
  assert.equal(x.doc.activeElement,p.cancel);p.cancel.onclick();assert.deepEqual(x.data,original);
  openHourlySchedule(x).confirm.onclick();
  assert.deepEqual(x.state(),{...start,routineSchedule:{version:1,createdAt:8580,at:8640,name:'Nueva semana',week}});
  assert.equal(x.get('copydays').disabled,true);assert.equal(x.get('defaultdays').disabled,true);assert.equal(x.get('routine-slot-0').disabled,true);
  assert.match(x.get('routine-schedule-note').textContent,/Nueva semana.*2030-01-07/);
  assert.equal(openHourlyTemplate(x).confirm,undefined);
  assert.match(x.get('m-template-status').textContent,/Ya hay una rutina programada/);
  const queued=x.state(),entries=[...x.data];x.close();x=await session(queued,{entries});
  x.get('tab-routine').click();assert.equal(x.get('routine-schedule-cancel').hidden,false);
  x.data.set(key,templateBytes('a','Nueva semana',templateWeek('sleep')));
  x.get('hour').click();
  assert.deepEqual(x.state(),{...step(start),week});
  assert.equal(x.get('routine-schedule-cancel').hidden,true);assert.equal(x.get('copydays').disabled,false);
  assert.equal(x.get('routine-slot-0').disabled,false);
  assert.match(x.get('routine-schedule-note').textContent,/Se aplicó/);
  assert.equal(x.data.get('routinebound-debug-v1'),'debug-sentinel');
  assert.equal(x.data.get(hourlyDebugTemplatePrefix+'a'),bytes);
 }finally{x.close()}
});
test('hourly schedule and cancellation use the durable save boundary, including declined confirmation and retry',async()=>{
 let fail=false,consent=false;
 const start={...initial('basic'),hour:143},key=hourlyTemplatePrefix+'a',bytes=templateBytes('a','Nueva',templateWeek('water'));
 const x=await session(start,{entries:[[key,bytes]],failWrite:k=>fail&&k==='routinebound-v1',confirm:()=>consent});
 try{
  x.get('tab-routine').click();const before=new Map(x.data),p=openHourlySchedule(x);
  fail=true;p.confirm.onclick();assert.deepEqual(x.data,before);assert.match(x.get('m-template-status').textContent,/No se pudo guardar/);
  fail=false;p.confirm.onclick();const queued=x.state(),saved=new Map(x.data);assert(queued.routineSchedule);
  x.get('routine-schedule-cancel').click();assert.deepEqual(x.data,saved);
  consent=true;fail=true;x.get('routine-schedule-cancel').click();assert.deepEqual(x.data,saved);
  assert.match(x.get('m-template-status').textContent,/No se pudo guardar/);
  fail=false;x.get('routine-schedule-cancel').click();
  assert.deepEqual(x.state(),start);assert.equal(x.get('routine-schedule-cancel').hidden,true);
  assert.equal(x.doc.activeElement,x.get('routine-schedule-note'));assert.equal(x.data.get(key),bytes);
 }finally{x.close()}
});
test('hourly UI waits for a decision produced at Monday and applies immediately after resolution',async()=>{
 const start={...initial(),hour:143,place:'school',week:templateWeek('study')};
 start.skills.coding=4.9;start.memory.coding=4.9;
 const week=templateWeek('water'),x=await session(start,{entries:[[hourlyTemplatePrefix+'a',templateBytes('a','Nueva',week)]]});
 try{
  x.get('tab-routine').click();openHourlySchedule(x).confirm.onclick();x.get('hour').click();
  assert.equal(x.state().hour,144);assert.equal(x.state().event,'project');assert(x.state().routineSchedule);
  assert.deepEqual(x.state().week,start.week);assert.match(x.get('routine-schedule-note').textContent,/Pendiente: resuelve/);
  assert.equal(x.get('hour').disabled,true);
  x.get('event').children[0].children.find(n=>n.textContent==='Rechazar').click();
  assert.equal(x.state().hour,144);assert.equal(x.state().event,null);
  assert.deepEqual(x.state().week,week);assert.equal(x.state().routineSchedule,undefined);
  assert.match(x.get('routine-schedule-note').textContent,/Se aplicó/);
 }finally{x.close()}
});
test('debug scheduling, console cancellation and UI application use the same isolated pending snapshot',async()=>{
 const start={...initial('basic'),hour:143,week:templateWeek('rest')},week=templateWeek('water');
 const key=hourlyDebugTemplatePrefix+'a',bytes=templateBytes('a','Nueva',week);
 const x=await session(start,{debug:true,entries:[[key,bytes],[hourlyTemplatePrefix+'normal',bytes],['routinebound-v1','normal-sentinel']]});
 try{
  assert(x.api);assert.equal(x.api.execute('routine.scheduleWeek normal').ok,false);
  assert(x.api.execute('routine.scheduleWeek a').ok);const queued=x.state();
  assert.deepEqual(x.api.execute('routine.inspectSchedule').result,queued.routineSchedule);
  assert.equal(x.api.report().trace.at(-1).command,'routine.scheduleWeek');
  x.get('tab-routine').click();assert.match(x.get('routine-schedule-note').textContent,/Nueva/);
  assert(x.api.execute('routine.cancelScheduledWeek').ok);assert.deepEqual(x.state(),start);
  assert.equal(x.api.execute('routine.inspectSchedule').result,null);
  openHourlySchedule(x).confirm.onclick();assert.deepEqual(x.state(),queued);
  assert(x.api.execute('time.advance 1h').ok);
  assert.deepEqual(x.state(),{...step(start),week});
  assert.deepEqual(x.api.report().trace.at(-1).routineActivation,{name:'Nueva',at:8640,appliedAt:8640});
  assert(x.get('routine-schedule-cancel').hidden);assert.equal(x.data.get('routinebound-v1'),'normal-sentinel');
  assert.equal(x.data.get(key),bytes);assert.equal(x.data.get(hourlyTemplatePrefix+'normal'),bytes);
 }finally{x.close()}
});

test('debug stale undo cannot overwrite another saved state',async()=>{
 const x=await session(initial(),{debug:true,entries:[['routinebound-v1','normal-sentinel']]});
 try{
  assert(x.api.execute('money.set 100').ok);const local=x.api.getState();
  const winner=JSON.stringify({...local,moneyCents:'20000'});x.data.set(x.saveKey,winner);
  const before=x.api.report().trace;const r=x.api.execute('debug.undo');
  assert.equal(r.ok,false);assert.match(r.error,/STALE_STORAGE/);
  assert.equal(x.data.get(x.saveKey),winner);assert.deepEqual(x.api.getState(),local);
  assert.deepEqual(x.api.report().trace,before);assert.equal(x.data.get('routinebound-v1'),'normal-sentinel');
 }finally{x.close()}
});
test('debug stale edit cannot overwrite another saved state',async()=>{
 const x=await session(initial(),{debug:true,entries:[['routinebound-v1','normal-sentinel']]});
 try{
  const local=x.api.getState(),winner=JSON.stringify({...local,moneyCents:'20000'});x.data.set(x.saveKey,winner);
  const before=x.api.report().trace;const r=x.api.execute('money.set 300');
  assert.equal(r.ok,false);assert.match(r.error,/STALE_STORAGE/);
  assert.equal(x.data.get(x.saveKey),winner);assert.deepEqual(x.api.getState(),local);
  assert.deepEqual(x.api.report().trace,before);assert.equal(x.data.get('routinebound-v1'),'normal-sentinel');
 }finally{x.close()}
});
test('debug failed write preserves state and undo; retry persists exactly',async()=>{
 let fail=false;const x=await session(initial(),{debug:true,failWrite:()=>fail,entries:[['routinebound-v1','normal-sentinel']]});
 try{
  const saved=x.data.get(x.saveKey),local=x.api.getState(),trace=x.api.report().trace;
  fail=true;const r=x.api.execute('money.set 300');assert.equal(r.ok,false);assert.match(r.error,/ROUTINE_STORAGE_FAILED/);
  assert.equal(x.data.get(x.saveKey),saved);assert.deepEqual(x.api.getState(),local);assert.deepEqual(x.api.report().trace,trace);
  fail=false;assert(x.api.execute('money.set 300').ok);assert.equal(x.state().moneyCents,'30000');
  assert(x.api.execute('debug.undo').ok);assert.deepEqual(x.api.getState(),local);assert.equal(x.data.get(x.saveKey),saved);
  assert.equal(x.data.get('routinebound-v1'),'normal-sentinel');
 }finally{x.close()}
});
function debugElement(root,match){if(match(root))return root;for(const child of root.children??[]){if(typeof child==='object'){const found=debugElement(child,match);if(found)return found}}return null;}
function cloneDebugNormal(x){const button=debugElement(x.doc.body,n=>n.tagName==='button'&&n.textContent==='Clonar partida normal');assert(button);button.click();return debugElement(x.doc.body,n=>n.className==='dev-output').textContent;}
test('debug clone write failure preserves trace, memory and both saved games until retry',async()=>{
 let fail=false;const normal=JSON.stringify({...initial(),moneyCents:'12300'}),x=await session(initial(),{debug:true,entries:[['routinebound-v1',normal]],failWrite:()=>fail});
 try{
  assert(x.api.execute('time.advance 1h').ok);const local=x.api.getState(),saved=x.data.get(x.saveKey),trace=x.api.report().trace;assert(trace.length>0);
  fail=true;assert.match(cloneDebugNormal(x),/ROUTINE_STORAGE_FAILED/);
  assert.equal(x.data.get(x.saveKey),saved);assert.deepEqual(x.api.getState(),local);assert.deepEqual(x.api.report().trace,trace);assert.equal(x.data.get('routinebound-v1'),normal);
  fail=false;assert.match(cloneDebugNormal(x),/Partida normal clonada/);assert.deepEqual(x.api.getState(),load(normal));assert.deepEqual(x.state(),load(normal));assert.deepEqual(x.api.report().trace,[]);assert.equal(x.data.get('routinebound-v1'),normal);
 }finally{x.close()}
});
test('debug clone from stale tab cannot overwrite newer debug state or clear trace',async()=>{
 const normal=JSON.stringify({...initial(),moneyCents:'12300'}),x=await session(initial(),{debug:true,entries:[['routinebound-v1',normal]]});
 try{
  assert(x.api.execute('time.advance 1h').ok);const local=x.api.getState(),trace=x.api.report().trace;assert(trace.length>0);
  const winner=JSON.stringify({...local,moneyCents:'20000'});x.data.set(x.saveKey,winner);
  assert.match(cloneDebugNormal(x),/STALE_STORAGE/);assert.deepEqual(x.api.getState(),local);assert.equal(x.data.get(x.saveKey),winner);assert.deepEqual(x.api.report().trace,trace);assert.equal(x.data.get('routinebound-v1'),normal);
 }finally{x.close()}
});
