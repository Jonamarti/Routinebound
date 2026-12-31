import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createPausedJumpStorage} from '../web/ui/paused-jump-storage.mjs';
import {mountMinuteLab,minuteSaveKey,fastChunkMinutes} from '../web/minute-lab.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {createMinuteFood,planMinuteFood,forecastMinuteFood,foodDuration} from '../web/domain/minute-food.mjs';
import {consumeCarFuel} from '../web/domain/car.mjs';
import {minuteTemplatePrefix} from '../web/application/routine-templates.mjs';

const html=readFileSync(new URL('../web/minute.html',import.meta.url),'utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
class Element{
 constructor(){this.children=[];this._text='';this.value='';this.disabled=false;this.hidden=false;this.attrs={};this.style={};this.id='';this.className='';this.listeners={};this.focused=false;}
 set textContent(v){this._text=String(v);this.children=[];}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}
 replaceChildren(...nodes){this._text='';this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(k,v){this.attrs[k]=String(v);}
 removeAttribute(k){delete this.attrs[k];}
 getAttribute(k){return this.attrs[k]??null;}
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
 contains(node){return node===this||this.children.some(c=>c?.contains?.(node));}
 getBoundingClientRect(){return {left:0,top:0,width:400,height:300};}
 setPointerCapture(){}
 focus(){this.focused=true;}
 click(){if(!this.disabled)this.onclick?.();}
}
function session({state,data,failWrite=false,confirmReset=()=>true,confirmRoutine=()=>true,jumpStorage}={}){
 const nodes=Object.fromEntries(ids.map(id=>[id,new Element()]));
 function find(node,id){if(!node||typeof node!=='object')return null;if(node.id===id)return node;for(const child of node.children){const found=find(child,id);if(found)return found;}return null;}
 const doc={activeElement:null,getElementById:id=>nodes[id]??Object.values(nodes).map(n=>find(n,id)).find(Boolean),createElement:()=>enableFocus(new Element())};
 function enableFocus(node){
  node.focus=()=>{if(doc.activeElement)doc.activeElement.focused=false;node.focused=true;doc.activeElement=node;};
  return node;
 }
 for(const node of Object.values(nodes))enableFocus(node);
 nodes['m-contact-detail'].append(nodes['m-contact-back']);
 data=data??new Map();
 if(state)data.set(minuteSaveKey,JSON.stringify(state));
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>{if(typeof failWrite==='function'?failWrite():failWrite)throw Error('quota');data.set(k,v);}};
 let serial=0;const queue=new Map();
 const app=mountMinuteLab({doc,storage,confirmReset,jumpStorage,confirmRoutine,schedule:(fn,delay)=>{const id=++serial;queue.set(id,{fn,delay});return id;},unschedule:id=>queue.delete(id)});
 const get=id=>doc.getElementById('m-'+id);
 function step(){
  const item=queue.entries().next().value;
  assert.ok(item,'No callback scheduled');
  const [id,{fn}]=item;queue.delete(id);fn();
 }
 function drain(){let n=0;while(queue.size){assert.ok(n++<1000,'Runaway timer');step();}return n;}
 return {app,get,data,queue,step,drain,focus:()=>doc.activeElement,setScrollingElement:element=>{doc.scrollingElement=element;},state:app.getState,click:id=>get(id).click(),dispose:app.dispose};
}
test('automatic food preview quotes only the immediate eligible action without spending or advancing',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 const state=createMinuteGame({profile:'basic',food:true,walking:true,place:'work',minute:480,week});
 const manual=executeMinuteCommand(state,{type:'food.configure',mode:'manual',target:14,budgetCents:'4400'}).state;
 const home=createMinuteGame({profile:'basic',food:true,walking:true,place:'home',minute:480,week});
 const busy=executeMinuteCommand(state,{type:'activity.start',id:'rest',duration:15}).state;
 for(const [fixture,expected] of [[state,/Previsión ahora: Comprar ingredientes.*14 de arroz y 14 de verduras.*30,80 €.*min/],
  [home,/Previsión ahora: Ir a Comercio.*12 min.*al llegar/],
  [manual,null],[busy,null],[{...state,moneyCents:'0'},null]]){
  const x=session({state:fixture});
  try{
   const before=x.data.get(minuteSaveKey);
   assert.doesNotMatch(x.get('food-status').textContent,/Previsión ahora:/);
   x.click('tab-economy');
   const summary=x.get('food-status').textContent;
   if(expected)assert.match(summary,expected);
   else assert.doesNotMatch(summary,/Previsión ahora:/);
   assert.equal(x.data.get(minuteSaveKey),before);
   assert.deepEqual(x.state(),loadMinuteGame(before));
  }finally{x.dispose();}
 }
});
test('automatic food preview agrees with the real next kitchen activity and protects scheduled work',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 for(const [container,id,durationText,minutes] of [
  ['pantry','domestic.cook',/Cocinar 14 raciones · 2 h 30 min · sin coste adicional/,150],
  ['bag','domestic.store',/Guardar la compra · 5 min/,5],
 ]){
  const state=createMinuteGame({profile:'basic',food:true,walking:true,place:'home',minute:480,week});
  for(const product of ['rice','vegetables']){
   state.food.lots.push({id:state.food.nextId++,container,product,quantity:14,created:480,expires:product==='rice'?null:480+4320});
   state.food.bought[product]=14;state.food.supplied[product]+=14;
  }
  assert.deepEqual(loadMinuteGame(JSON.stringify(state)),state);
  const x=session({state});
  try{
   const before=x.data.get(minuteSaveKey);
   x.click('tab-economy');
   assert.match(x.get('food-status').textContent,durationText);
   assert.equal(x.data.get(minuteSaveKey),before);
   const started=executeMinuteCommand(state,{type:'routine.advance',minutes:1});
   assert.equal(started.state.timeline.activity.id,id);
   assert.equal(started.state.timeline.activity.end-started.state.timeline.activity.start,minutes);
   assert.equal(started.state.moneyCents,state.moneyCents);
  }finally{x.dispose();}
  const withWork=structuredClone(state);withWork.week.forEach(day=>day[8]='work');
  const y=session({state:withWork});
  try{
   y.click('tab-economy');
   assert.doesNotMatch(y.get('food-status').textContent,/Previsión ahora:/);
  }finally{y.dispose();}
 }
});
test('manual bank controls authorize a timed visit and persist the collected ingredients',()=>{
 const state=createMinuteGame({profile:'basic',food:true,walking:true,place:'food-bank',minute:480});
 state.moneyCents='0';
 const x=session({state});
 try{
  x.click('aid-enable');assert(x.state().foodBank);
  assert.match(x.get('aid-status').textContent,/08:00–20:00/);
  assert.match(x.get('aid-status').textContent,/Puedes solicitar ayuda/);
  x.click('aid-collect');assert.equal(x.state().timeline.activity.id,'aid.collect');
  assert.match(x.get('active').textContent,/Recoger ayuda alimentaria/);
  x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,500);
  assert.equal(x.state().foodBank.totalVisits,1);
  assert.deepEqual(x.state().food.aidReceived,{rice:4,vegetables:4});
  assert.equal(x.state().moneyCents,'0');
  assert.deepEqual(loadMinuteGame(x.data.get(minuteSaveKey)),x.state());
 }finally{x.dispose();}
});
test('food-bank button agrees with settled cash while accrued wages and a cancelled visit stay separate',()=>{
 const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code);return r.state;};
 const action=(s,id,options={})=>run(s,{type:'activity.start',id,...options});
 const finish=s=>run(s,{type:'advance',minutes:s.timeline.activity.end-s.timeline.minute});
 for(const [worked,wallet] of [[90,'150'],[120,'600']]){
  let s=createMinuteGame({profile:'basic',food:true,walking:true,place:'work',minute:960});s.moneyCents='0';
  s=run(s,{type:'payroll.monthly.enable',payDay:2});s=run(s,{type:'foodBank.enable'});
  s=finish(action(s,'work',{duration:worked}));s=finish(action(s,'travel',{destination:'food-bank'}));
  const pending=session({state:s});
  try{
   assert.equal(pending.state().monthlyPayroll.pendingCents,String(worked*15));
   assert.equal(pending.get('aid-collect').disabled,false);
   pending.click('aid-collect');pending.click('plus5');pending.drain();
   const before=pending.state();pending.click('cancel');
   assert.deepEqual(pending.state().foodBank,before.foodBank);
   assert.deepEqual(pending.state().food.aidReceived,before.food.aidReceived);
  }finally{pending.dispose();}
  while(s.timeline.minute<1919)s=finish(action(s,'rest',{duration:Math.min(60,1919-s.timeline.minute)}));
  const opening=session({state:action(s,'rest',{duration:1})});
  try{
   assert.equal(opening.get('aid-collect').disabled,true);
   opening.click('plus1');opening.drain();
   assert.equal(opening.state().moneyCents,wallet);
   assert.equal(opening.state().monthlyPayroll.pendingCents,'0');
   const richer=wallet==='600';
   assert.equal(opening.get('aid-collect').disabled,richer);
   assert.match(opening.get('aid-status').textContent,richer?/Puedes adquirir las provisiones mínimas/:/Puedes solicitar ayuda/);
   if(richer){
    const before=opening.state();
    opening.click('aid-collect');assert.deepEqual(opening.state(),before);
    const rejected=executeMinuteCommand(before,{type:'foodBank.collect'});
    assert.equal(rejected.code,'AID_CAN_AFFORD_FOOD');
   }
  }finally{opening.dispose();}
 }
});
test('granular browser page has unique controls, entry and a link from hourly prototype',()=>{
 assert.equal(new Set(ids).size,ids.length);
 for(const id of ['clock','money','active','remaining','progress','auto','pause','speed','plus1','plus5','hour','day','week','finish','resume','event','accept','reject','reset']){
  assert.ok(ids.includes('m-'+id),id);
 }
 assert.match(html,/src="minute-lab-entry\.mjs"/);
 assert.match(readFileSync(new URL('../web/hourly.html',import.meta.url),'utf8'),/href="minute\.html"/);
});
test('real manual action completes in one minute with independent local save',()=>{
 const data=new Map([['routinebound-v1','legacy']]);
 const x=session({data});
 try{
  x.click('start');assert.match(x.get('active').textContent,/Beber agua/);
  assert.match(x.get('clock').textContent,/00:00/);
  x.click('plus1');x.drain();
  assert.match(x.get('clock').textContent,/00:01/);
  assert.equal(x.state().timeline.activity,null);
  assert.equal(loadMinuteGame(data.get(minuteSaveKey)).timeline.minute,1);
  assert.equal(data.get('routinebound-v1'),'legacy');
 }finally{x.dispose();}
});
test('legacy travel changes place only upon completion and finish stops at exact boundary',()=>{
 const x=session({state:createMinuteGame({food:true,walking:false})});
 try{
  x.get('destination').value='gym';x.get('destination').onchange();
  x.click('travel');x.click('plus5');x.drain();
  assert.equal(x.state().place,'home');
  assert.match(x.get('remaining').textContent,/25 min restantes/);
  assert.equal(x.get('progress').value,5);assert.equal(x.get('progress').max,30);
  x.click('finish');x.drain();
  assert.equal(x.state().place,'gym');assert.equal(x.state().timeline.minute,30);
  assert.equal(x.state().timeline.activity,null);
 }finally{x.dispose();}
});
test('routine editor keeps an already served slot read-only after reload but allows editing the next slot',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));week[1][0]='water';
 const a=session({state:createMinuteGame({profile:'basic',week})});
 a.click('plus1');a.drain();
 assert.equal(a.state().timeline.minute,1);
 assert.equal(a.state().servedSlot,0);
 a.dispose();
 const x=session({data:a.data});
 try{
  x.click('tab-routine');
  x.get('edit-day').value='1';x.get('edit-day').onchange();
  x.get('edit-hour').value='0';x.get('edit-hour').onchange();
  assert.equal(x.get('edit').disabled,true);
  assert.match(x.get('edit').getAttribute('title'),/ya se ha completado/);
  assert.match(x.get('edit-note').textContent,/Elige otro bloque/);
  assert.equal(x.get('edit-action').disabled,true);
  const old=x.state();x.click('edit');assert.deepEqual(x.state(),old);
  x.get('edit-hour').value='1';x.get('edit-hour').onchange();
  assert.equal(x.get('edit').disabled,false);
  assert.equal(x.get('edit-action').disabled,false);
  assert.equal(x.get('edit-note').textContent,'');
  x.get('edit-action').value='hygiene';x.click('edit');
  assert.equal(x.state().week[1][1],'hygiene');
  assert.equal(x.state().week[1][0],'water');
  assert.equal(x.state().timeline.minute,1);
  assert.equal(x.state().servedSlot,0);
 }finally{x.dispose();}
});
test('weekly fast-forward yields between bounded chunks and can pause and resume',()=>{
 const start=createMinuteGame({profile:'learning'}),x=session({state:start});
 try{
  x.click('week');assert.equal(x.queue.size,1);assert.equal(x.state().timeline.minute,0);
  x.step();assert.equal(x.state().timeline.minute,fastChunkMinutes);
  x.click('pause');assert.equal(x.queue.size,0);assert.equal(x.app.isRunning(),false);
  assert.equal(x.app.getTarget(),10080);assert.equal(x.get('resume').disabled,false);
  x.click('resume');assert.ok(x.drain()>1);
  const expected=executeMinuteCommand(start,{type:'routine.advance',minutes:10080});
  assert.ok(expected.ok);assert.deepEqual(x.state(),expected.state);
  assert.equal(x.app.getTarget(),null);assert.match(x.get('status').textContent,/completado/);
  assert.match(x.get('summary').textContent,/168 h/);assert.match(x.get('summary').textContent,/30 h/);
 }finally{x.dispose();}
});
test('fast-forward stops on an event, retains its target and resumes only explicitly',()=>{
 const start=createMinuteGame({place:'school',week:Array.from({length:7},()=>Array(24).fill('study'))});
 start.skills.coding=4.99;start.memory.coding=4.99;
 const x=session({state:start});
 try{
  x.click('hour');x.step();
  const stopped=x.state().timeline.minute;
  assert.ok(stopped>0&&stopped<60);assert.equal(x.queue.size,0);
  assert.equal(x.state().event,'project');assert.equal(x.get('event').hidden,false);
  assert.equal(x.get('resume').disabled,true);assert.equal(x.app.getTarget(),60);
  x.click('accept');assert.equal(x.state().moneyCents,'44000');
  assert.equal(x.state().timeline.minute,stopped);assert.equal(x.queue.size,0);
  assert.equal(x.get('resume').disabled,false);x.click('resume');x.drain();
  assert.equal(x.state().timeline.minute,60);assert.equal(x.state().event,null);
  assert.equal(x.state().moneyCents,'44000');assert.equal(x.app.getTarget(),null);
 }finally{x.dispose();}
});
test('rehydrating a paused event blocks early choice and never advances without Resume',async()=>{
 const initial=createMinuteGame({place:'school',week:Array.from({length:7},()=>Array(24).fill('study'))});
 initial.skills.coding=4.99;initial.memory.coding=4.99;
 const paused=executeMinuteCommand(initial,{type:'routine.advance',minutes:60}).state;
 assert.equal(paused.event,'project');
 for(const reset of [false,true]){
  let release, discarded=0;
  const jumpStorage={canRestore:()=>true,restore:()=>new Promise(resolve=>release=resolve),discard:()=>{discarded++;},remember(){}};
  const x=session({state:paused,jumpStorage});
  try{
   assert.equal(x.get('accept').disabled,true);x.get('accept').onclick();
   assert.deepEqual(x.state(),paused);
   if(reset)x.click('reset');
   release(60);await Promise.resolve();
   assert.equal(x.queue.size,0);
   if(reset){assert.equal(x.app.getTarget(),null);assert.equal(x.state().timeline.minute,0);assert.ok(discarded);}
   else{
    assert.equal(x.app.getTarget(),60);assert.equal(x.get('resume').disabled,true);
    x.click('accept');assert.equal(x.state().moneyCents,'44000');assert.equal(x.queue.size,0);
    x.click('resume');x.drain();assert.equal(x.state().timeline.minute,60);
    assert.equal(x.state().moneyCents,'44000');
   }
  }finally{x.dispose();}
 }
});
test('auto mode uses selected simulated minutes per second and pauses immediately',()=>{
 const x=session({state:createMinuteGame({profile:'basic'})});
 try{
  x.click('auto');assert.equal([...x.queue.values()][0].delay,1000);
  x.step();assert.equal(x.state().timeline.minute,5);
  x.get('speed').value='15';x.step();assert.equal(x.state().timeline.minute,20);
  x.click('pause');assert.equal(x.queue.size,0);assert.equal(x.app.isRunning(),false);
 }finally{x.dispose();}
});
test('reload preserves active activity and its exact minute, not a running browser timer',()=>{
 const x=session();
 x.get('action').value='hygiene';x.get('action').onchange();x.click('start');x.click('plus5');x.drain();
 const before=x.state();x.dispose();
 const y=session({data:x.data});
 try{
  assert.deepEqual(y.state(),before);assert.equal(y.queue.size,0);assert.match(y.get('remaining').textContent,/5 min restantes/);
  y.click('finish');y.drain();assert.equal(y.state().timeline.minute,10);assert.equal(y.state().timeline.activity,null);
 }finally{y.dispose();}
});
test('invalid saved data is not overwritten before explicit reset confirmation',()=>{
 let confirmed=false;
 const data=new Map([[minuteSaveKey,'invalid'],['routinebound-v1','untouched']]);
 const x=session({data,confirmReset:()=>confirmed});
 try{
  assert.equal(x.get('plus1').disabled,true);assert.match(x.get('storage-warning').textContent,/no es válido/);
  x.click('plus1');x.click('reset');assert.equal(data.get(minuteSaveKey),'invalid');
  confirmed=true;x.click('reset');assert.equal(x.get('plus1').disabled,false);
  assert.equal(loadMinuteGame(data.get(minuteSaveKey)).timeline.minute,0);
  assert.equal(data.get('routinebound-v1'),'untouched');
 }finally{x.dispose();}
});
test('storage quota errors do not erase in-memory gameplay progress',()=>{
 const x=session({failWrite:true});
 try{x.click('plus5');x.drain();assert.equal(x.state().timeline.minute,5);
 assert.match(x.get('storage-warning').textContent,/progreso sigue en memoria/);}
 finally{x.dispose();}
});
test('retry saves the already completed purchase without running it again or advancing time',()=>{
 const init=createMinuteGame({profile:'basic',walking:true,place:'work',food:true,minute:420});
 const started=executeMinuteCommand(init,{type:'activity.start',id:'domestic.buy',quantities:{rice:2,vegetables:2}});
 assert.ok(started.ok);
 let fail=true;
 const x=session({state:started.state,failWrite:()=>fail});
 try{
  assert.equal(x.get('retry-save').hidden,true);
  x.click('finish');x.drain();
  const after=x.state();assert.equal(after.timeline.minute,440);assert.equal(after.moneyCents,'44560');
  assert.equal(loadMinuteGame(x.data.get(minuteSaveKey)).timeline.minute,420);
  assert.equal(x.get('retry-save').hidden,false);
  x.click('retry-save');
  assert.match(x.get('storage-warning').textContent,/sigue en memoria/);
  assert.equal(loadMinuteGame(x.data.get(minuteSaveKey)).timeline.minute,420);
  fail=false;x.click('retry-save');
  assert.deepEqual(loadMinuteGame(x.data.get(minuteSaveKey)),after);
  assert.deepEqual(x.state(),after);
  assert.equal(x.get('retry-save').hidden,true);
  assert.equal(x.get('storage-warning').textContent,'');
  assert.match(x.get('status').textContent,/guardada localmente/);
 }finally{x.dispose();}
});
test('retry does not replace a checkpoint committed by another tab while saving was unavailable',()=>{
 const init=createMinuteGame({profile:'basic',walking:true,place:'work',food:true,minute:420});
 let fail=true;
 const x=session({state:init,failWrite:()=>fail});
 try{
  x.click('plus5');x.drain();
  assert.equal(x.get('retry-save').hidden,false);
  const external=executeMinuteCommand(init,{type:'routine.advance',minutes:1});assert.ok(external.ok);
  const raw=JSON.stringify(external.state);x.data.set(minuteSaveKey,raw);
  fail=false;x.click('retry-save');
  assert.equal(x.data.get(minuteSaveKey),raw);
  assert.match(x.get('storage-warning').textContent,/Otra pestaña/);
  assert.equal(x.get('retry-save').hidden,true);
  assert.equal(x.get('plus1').disabled,true);
 }finally{x.dispose();}
});
test('a completed unsaved purchase survives in memory and offers recovery after a different tab wins',()=>{
 const init=createMinuteGame({profile:'basic',walking:true,place:'work',food:true,minute:420});
 const started=executeMinuteCommand(init,{type:'activity.start',id:'domestic.buy',quantities:{rice:2,vegetables:2}});assert.ok(started.ok);
 let fail=true;const x=session({state:started.state,failWrite:()=>fail});
 try{
  assert.equal(x.get('recovery-save').hidden,true);
  x.click('finish');x.drain();const after=x.state();
  assert.equal(after.timeline.minute,440);assert.equal(after.moneyCents,'44560');
  assert.equal(x.get('recovery-save').hidden,false);
  const external=executeMinuteCommand(started.state,{type:'routine.advance',minutes:1});
  assert.ok(external.ok);const raw=JSON.stringify(external.state);x.data.set(minuteSaveKey,raw);
  fail=false;x.click('retry-save');
  assert.equal(x.data.get(minuteSaveKey),raw);assert.deepEqual(x.state(),after);
  assert.equal(x.get('retry-save').hidden,true);assert.equal(x.get('plus1').disabled,true);
  assert.equal(x.get('recovery-save').hidden,false);assert.equal(x.get('recovery-save').disabled,false);
  assert.match(x.get('storage-warning').textContent,/descarga una copia antes de recargar/);
 }finally{x.dispose();}
});
test('routine editor saves valid blocks but cannot change a currently running activity',()=>{
 const x=session({state:createMinuteGame({food:false})});
 try{
  x.get('edit-day').value='1';x.get('edit-hour').value='0';x.get('edit-hour').onchange();
  x.get('edit-action').value='rest';x.click('edit');
  assert.equal(x.state().week[1][0],'rest');assert.match(x.get('plan').textContent,/Descansar/);
  x.click('plus1');x.drain();assert.equal(x.state().timeline.activity.id,'rest');
  assert.equal(x.get('edit').disabled,true);
  x.click('cancel');assert.equal(x.get('edit').disabled,false);
 }finally{x.dispose();}
});

test('seven views switch without advancing time or mutating the saved game',()=>{
 const x=session();
 try{
  const before=x.state(),views=['world','profile','contacts','routine','economy','journal','settings'];
  for(const view of views){
   x.click('tab-'+view);
   for(const name of views){
    assert.equal(x.get('view-'+name).hidden,name!==view);
    assert.equal(x.get('tab-'+name).getAttribute('aria-current'),name===view?'page':null);
   }
  }
  assert.deepEqual(x.state(),before);
  x.click('tab-world');x.click('view-agenda');assert.equal(x.get('view-routine').hidden,false);
 }finally{x.dispose();}
});
test('map marker inspection, zoom and pan do not change simulation state',()=>{
 const x=session();
 try{
  const before=x.state();x.click('place-gym');
  assert.equal(x.get('destination').value,'gym');assert.match(x.get('selected-name').textContent,/Dojo/);
  assert.equal(x.get('place-home').getAttribute('aria-current'),'location');
  assert.equal(x.get('place-gym').getAttribute('aria-pressed'),'true');
  x.click('map-plus');x.click('map-plus');assert.equal(x.get('map-zoom').textContent,'200 %');
  assert.equal(x.get('map').getAttribute('data-detail'),'near');
  x.click('map-left');x.click('map-center');x.click('tab-profile');x.click('tab-world');
  assert.equal(x.get('map-zoom').textContent,'200 %');
  assert.deepEqual(x.state(),before);
 }finally{x.dispose();}
});
test('keyboard travel and cancellation keep focus on the next usable control only on success',()=>{
 const state=createMinuteGame({profile:'basic',walking:true,place:'home',minute:420});
 const x=session({state});
 try{
  x.click('place-work');assert.deepEqual(x.state(),state);
  x.get('travel').focus();x.get('travel').onclick({detail:0});
  assert.equal(x.focus(),x.get('finish'));assert.equal(x.state().timeline.minute,420);
  assert.equal(x.state().timeline.activity.id,'travel');
  x.click('plus5');x.drain();
  x.get('cancel').focus();x.get('cancel').onclick({detail:0});
  assert.equal(x.focus(),x.get('destination'));assert.equal(x.state().timeline.minute,425);
  assert.equal(x.state().timeline.activity,null);assert.equal(x.state().place,null);
  assert.deepEqual(x.state().mobility.position,{edge:'home:work',offset:400});
  assert.deepEqual(loadMinuteGame(x.data.get(minuteSaveKey)),x.state());
  x.get('cancel').focus();x.get('cancel').onclick({detail:0});
  assert.equal(x.focus(),x.get('cancel'));
  x.get('travel').focus();x.get('travel').onclick({detail:1});
  assert.equal(x.state().timeline.activity.id,'travel');
  assert.equal(x.focus(),x.get('travel'));
 }finally{x.dispose();}
});
test('keyboard finish moves from travel status only on unbroken arrival',()=>{
 for(const mode of ['held','leave-world','external-save','pointer']){
  const start=createMinuteGame({profile:'basic',walking:true,place:'home',minute:420});
  const x=session({state:start});
  try{
   x.click('place-work');x.click('travel');x.get('finish').focus();
   x.get('finish').onclick({detail:mode==='pointer'?1:0});
   assert.equal(x.focus(),x.get(mode==='pointer'?'finish':'status'));
   if(mode==='leave-world'){x.get('tab-profile').focus();x.click('tab-profile');}
   const external=mode==='external-save'?executeMinuteCommand(x.state(),{type:'routine.advance',minutes:5}).state:null;
   if(external)x.data.set(minuteSaveKey,JSON.stringify(external));
   x.drain();
   if(external){
    assert.equal(x.focus(),x.get('status'));assert.equal(x.state().timeline.minute,420);
    assert.deepEqual(loadMinuteGame(x.data.get(minuteSaveKey)),external);
   }else{
    assert.equal(x.focus(),x.get(mode==='held'?'action':mode==='leave-world'?'tab-profile':'finish'));
    assert.equal(x.state().timeline.minute,432);assert.equal(x.state().place,'work');
    assert.equal(x.state().timeline.activity,null);
   }
  }finally{x.dispose();}
 }
});
test('legacy confirmed map travel updates the current marker only after arrival',()=>{
 const x=session({state:createMinuteGame({food:true,walking:false})});
 try{
  x.click('place-gym');x.click('travel');x.click('plus5');x.drain();
  assert.equal(x.get('place-home').getAttribute('aria-current'),'location');
  assert.equal(x.get('place-gym').getAttribute('aria-current'),null);
  x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,30);assert.equal(x.state().place,'gym');
  assert.equal(x.get('place-home').getAttribute('aria-current'),null);
  assert.equal(x.get('place-gym').getAttribute('aria-current'),'location');
  assert.equal(x.get('travel').disabled,true);
 }finally{x.dispose();}
});
test('contacts and profile keep the original world information without advancing time',()=>{
 const x=session();
 try{
  const before=x.state();x.click('tab-contacts');x.click('contact-f');
  assert.equal(x.get('contacts').hidden,true);assert.match(x.get('contact-info').textContent,/Sara/);
  assert.equal(x.get('contact-back').focused,true);x.click('tab-profile');
  assert.match(x.get('player-profile').textContent,/Alex/);
  x.click('tab-contacts');assert.match(x.get('contact-info').textContent,/Sara/);
  x.click('contact-back');assert.equal(x.get('contacts').hidden,false);
  assert.equal(x.get('contact-f').focused,true);assert.deepEqual(x.state(),before);
 }finally{x.dispose();}
});
test('routine bulk edit buttons preserve simulation time and restore default week',()=>{
 const start=createMinuteGame({profile:'basic'}),x=session({state:start});
 try{
  x.get('edit-day').value='6';x.get('edit-day').onchange();x.click('copydays');
  for(let i=0;i<5;i++)assert.deepEqual(x.state().week[i],start.week[6]);
  assert.equal(x.state().timeline.minute,0);
  x.click('defaultdays');assert.deepEqual(x.state().week,start.week);
  assert.equal(x.state().timeline.minute,0);
  x.click('plus1');x.drain();assert.equal(x.get('copydays').disabled,true);
  assert.equal(x.get('defaultdays').disabled,true);
 }finally{x.dispose();}
});
test('economy remains accessible and accurate during an interrupted simulation',()=>{
 const start=createMinuteGame({place:'school',week:Array.from({length:7},()=>Array(24).fill('study'))});
 start.skills.coding=4.99;start.memory.coding=4.99;
 const x=session({state:start});
 try{
  x.click('tab-economy');x.click('hour');x.step();
  assert.equal(x.get('event').hidden,false);assert.equal(x.get('view-economy').hidden,false);
  x.click('accept');assert.match(x.get('economy-info').textContent,/440,00 €/);
  assert.equal(x.get('view-economy').hidden,false);
 }finally{x.dispose();}
});

test('automatic cooking distinguishes two no-funds conditions without inventing supplies',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));week.forEach(day=>day[8]='eat');
 for(const [cash,budget] of [['0','4400'],['45000','0']]){
  const state=createMinuteGame({profile:'basic',food:true,walking:true,place:'home',minute:480,week});
  state.moneyCents=cash;state.food.budgetCents=budget;
  const r=executeMinuteCommand(state,{type:'routine.advance',minutes:100});
  assert.equal(r.code,'OK');assert.equal(r.state.timeline.minute,580);
  assert.deepEqual(r.decisions.filter(a=>a.reason==='no_prepared_meal').map(a=>a.minute),[480]);
  assert.equal(r.state.moneyCents,cash);assert.deepEqual(r.state.food.bought,{rice:0,vegetables:0});
  assert.equal(r.state.food.cooked,0);assert.equal(r.state.food.eaten,0);
  assert.deepEqual(loadMinuteGame(JSON.stringify(r.state)),r.state);
 }
});
test('a meal missed only for lack of food has an explainable trace after a fast jump and reload',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));week.forEach(day=>day[8]='eat');
 const state=createMinuteGame({profile:'basic',food:true,walking:true,place:'home',minute:480,week});
 state.moneyCents='0';const x=session({state});
 try{
  x.click('hour');x.drain();
  assert.match(x.get('summary').textContent,/Bloques sin raciones: 1/);
  assert.equal(x.get('food-alert').hidden,true);
  assert.match(x.get('log').textContent,/Comida programada.*sin raciones/i);
  const persisted=x.data.get(minuteSaveKey);
  const reopened=session({data:x.data});
  try{
   assert.equal(reopened.data.get(minuteSaveKey),persisted);
   assert.doesNotMatch(reopened.get('summary').textContent,/Bloques sin raciones/);
   assert.match(reopened.get('log').textContent,/Comida programada.*sin raciones/i);
  }finally{reopened.dispose();}
 }finally{x.dispose();}
});
test('meal journal records one explanation per scheduled slot through cancel, reload and retry',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));week.forEach(day=>{day[8]='eat';day[9]='eat';});
 const state=createMinuteGame({profile:'basic',food:true,walking:true,place:'home',minute:480,week});
 state.moneyCents='0';
 const step=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code);return r.state;};
 const parallel=step(state,{type:'routine.advance',minutes:120});
 const begun=step(state,{type:'routine.advance',minutes:1});
 const cancelled=step(loadMinuteGame(JSON.stringify(begun)),{type:'activity.cancel'});
 const replay=step(cancelled,{type:'routine.advance',minutes:119});
 assert.deepEqual(replay.log,parallel.log);
 assert.deepEqual(replay.log.filter(m=>m.includes('Comida programada')).map(m=>m.match(/\d{2}:00/)[0]),['09:00','08:00']);
 assert.equal(replay.timeline.minute,parallel.timeline.minute);
 assert.equal(replay.moneyCents,parallel.moneyCents);
 assert.deepEqual(replay.food,parallel.food);
});
test('a meal actually eaten and the legacy no-inventory path do not create an inventory warning',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));week.forEach(day=>day[8]='eat');
 const ready=createMinuteGame({profile:'basic',food:true,walking:true,place:'home',minute:480,week});
 ready.food.lots.push({id:ready.food.nextId++,product:'meal',container:'fridge',quantity:1,created:480,expires:480+5760});
 ready.food.cooked=1;
 for(const product of ['rice','vegetables']){
  ready.food.bought[product]=1;ready.food.supplied[product]++;
 }
 const checked=loadMinuteGame(JSON.stringify(ready));
 const meal=executeMinuteCommand(checked,{type:'routine.advance',minutes:60});
 assert.ok(meal.ok,meal.code);assert.equal(meal.state.food.eaten,1);
 assert.equal(meal.state.log.some(line=>line.includes('Comida programada')),false);
 const legacy=createMinuteGame({profile:'basic',food:false,walking:true,place:'home',minute:480,week});
 legacy.moneyCents='0';
 const result=executeMinuteCommand(legacy,{type:'routine.advance',minutes:60});
 assert.equal(result.decisions[0].reason,'unaffordable');
 assert.equal(result.state.log.some(line=>line.includes('Comida programada')),false);
 assert.equal(result.state.food,null);
});
test('optional food menu cooks real stock and displays refrigerated and frozen portions',()=>{
 const x=session({state:createMinuteGame({profile:'basic',week:Array.from({length:7},()=>Array(24).fill('rest'))})});
 try{
  x.click('tab-economy');x.click('food-enable');
  assert.equal(x.state().food.cooked,0);assert.equal(x.get('food-enable').hidden,true);
  assert.match(x.get('food-status').textContent,/Total preparado: 0/);
  for(let i=0;i<4;i++){x.click('hour');x.drain();}
  assert.equal(x.state().timeline.minute,240);assert.equal(x.state().food.cooked,14);
  assert.equal(x.state().moneyCents,'41920');
  assert.match(x.get('food-status').textContent,/Nevera: 8 · Congelador: 6/);
  assert.match(x.get('food-status').textContent,/30,80 €/);
 }finally{x.dispose();}
});
test('menu target and budget can be configured without consuming time or creating food',()=>{
 const x=session();
 try{
  assert.equal(x.state().food.mode,'automatic');assert.equal(x.get('food-enable').hidden,true);
  x.get('food-target').value='8';x.get('food-budget').value='22,50';x.click('food-save');
  assert.equal(x.state().food.target,8);assert.equal(x.state().food.budgetCents,'2250');
  assert.equal(x.state().food.cooked,0);assert.equal(x.state().timeline.minute,0);
  assert.equal(x.state().moneyCents,'45000');
  x.get('food-target').value='15';x.click('food-save');
  assert.equal(x.state().food.target,8);
  assert.match(x.get('status').textContent,/no es válido/);
 }finally{x.dispose();}
});

test('new and explicitly reset browser games start with automatic food and no free provisions',()=>{
 const x=session();
 try{
  assert.equal(x.state().food.mode,'automatic');assert.equal(x.state().food.target,14);
  assert.equal(x.state().food.cooked,0);assert.equal(x.get('food-enable').hidden,true);
  x.click('plus5');x.drain();x.click('tab-settings');x.click('reset');
  assert.equal(x.state().timeline.minute,0);assert.equal(x.state().food.mode,'automatic');
  assert.equal(x.state().food.cooked,0);assert.equal(x.state().moneyCents,'45000');
 }finally{x.dispose();}
});
test('manual food controls use timed purchases, transport, storage, cooking and consumption',()=>{
 const x=session({state:createMinuteGame({profile:'basic',place:'work',food:true})});
 try{
  x.click('tab-economy');x.get('food-mode').value='manual';x.click('food-save');
  assert.equal(x.state().food.mode,'manual');assert.equal(x.state().timeline.minute,0);
  x.get('food-rice').value='2';x.get('food-vegetables').value='2';x.get('food-vegetables').oninput();x.click('food-buy');
  assert.equal(x.state().timeline.activity.id,'domestic.buy');
  assert.equal(x.state().moneyCents,'45000');
  x.click('finish');x.drain();assert.equal(x.state().moneyCents,'44560');
  assert.equal(x.state().timeline.minute,20);
  x.click('tab-world');x.get('destination').value='home';x.get('destination').onchange();
  x.click('travel');x.click('finish');x.drain();
  x.click('tab-economy');x.click('food-store');x.click('finish');x.drain();
  x.get('food-cook-quantity').value='2';x.get('food-cook-quantity').oninput();x.click('food-cook');x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,97);assert.equal(x.state().food.cooked,2);
  assert.match(x.get('food-status').textContent,/Nevera: 2/);
  x.click('tab-world');x.get('action').value='eat';x.get('action').onchange();x.click('start');x.click('finish');x.drain();
  assert.equal(x.state().food.eaten,1);assert.equal(x.state().moneyCents,'44560');
  assert.equal(x.state().timeline.minute,122);
 }finally{x.dispose();}
});
test('purchase controls distinguish initial funds and pre-completion housing settlement without charging on input',()=>{
 for(const [minute,cash,accepted,final,reason] of [
  [1420,'440',true,'-1200',/4,40/],[1430,'440',false,'440',/cuando termine/],
  [1430,'1640',true,'0',/4,40/],[420,'439',false,'439',/saldo disponible/],
 ]){
  const s=createMinuteGame({profile:'basic',walking:true,place:'work',food:true,minute});s.moneyCents=cash;
  const x=session({state:s});
  try{
   x.get('food-rice').value='2';x.get('food-rice').oninput();x.get('food-vegetables').value='2';x.get('food-vegetables').oninput();
   assert.deepEqual(x.state(),s);
   assert.equal(x.get('food-buy').disabled,!accepted);assert.match(x.get('food-buy-note').textContent,reason);
   const expected=executeMinuteCommand(s,{type:'activity.start',id:'domestic.buy',quantities:{rice:2,vegetables:2}});
   assert.equal(expected.ok,accepted);
   x.click('food-buy');assert.deepEqual(x.state(),expected.state);
   if(accepted){x.click('finish');x.drain();assert.equal(x.state().food.bought.rice,2);assert.equal(x.state().food.bought.vegetables,2);}
   assert.equal(x.state().moneyCents,final);
  }finally{x.dispose();}
 }
});
test('manual cooking availability forecasts expiration at completion and updates when portion count changes',()=>{
 const bought=planMinuteFood(createMinuteFood(0),'domestic.buy',{quantities:{rice:2,vegetables:2}},0,'work','45000').food;
 const pantry=planMinuteFood(bought,'domestic.store',{},0,'home','45000').food;
 const expiry=pantry.lots.find(l=>l.container==='pantry'&&l.product==='vegetables').expires;
 const duration=foodDuration('domestic.cook',{quantity:2});
 for(const offset of [-1,0]){
  const minute=expiry-duration+offset,start=createMinuteGame({profile:'basic',walking:true,place:'home',food:true,minute});
  start.food=forecastMinuteFood(pantry,0,minute);start.moneyCents='44560';
  const x=session({state:start});
  try{
   const set=n=>{const el=x.get('food-cook-quantity');el.value=n;el.oninput();};
   set('3');
   assert.equal(x.get('food-cook').disabled,true);
   assert.match(x.get('food-cook-note').textContent,/No hay ingredientes/);
   set('2');
   const expected=executeMinuteCommand(start,{type:'activity.start',id:'domestic.cook',quantity:2});
   assert.equal(expected.ok,offset===-1);
   assert.equal(x.get('food-cook').disabled,!expected.ok);
   if(!expected.ok){
    assert.equal(expected.code,'FOOD_STOCK');
    assert.match(x.get('food-cook-note').textContent,/caducará/);
    x.click('food-cook');assert.deepEqual(x.state(),start);
    set('1');assert.equal(x.get('food-cook').disabled,false);
    set('2');assert.equal(x.get('food-cook').disabled,true);
   }else{
    x.click('food-cook');assert.deepEqual(x.state(),expected.state);
    x.click('finish');x.drain();assert.equal(x.state().food.cooked,2);assert.equal(x.state().moneyCents,'44560');
   }
  }finally{x.dispose();}
 }
});
test('manual cooking does not suggest fewer servings when one serving will expire',()=>{
 const stock=at=>{
  const bought=planMinuteFood(createMinuteFood(at),'domestic.buy',{quantities:{rice:2,vegetables:2}},at,'work','45000').food;
  return planMinuteFood(bought,'domestic.store',{},at,'home','45000').food;
 };
 const pantry=stock(0), expiry=pantry.lots.find(l=>l.container==='pantry'&&l.product==='vegetables').expires;
 const minute=expiry-foodDuration('domestic.cook',{quantity:1});
 for(const fresh of [false,true]){
  const start=createMinuteGame({profile:'basic',walking:true,place:'home',food:true,minute});
  start.food=forecastMinuteFood(fresh?stock(480):pantry,fresh?480:0,minute);start.moneyCents='44560';
  const x=session({state:start});
  try{
   const portions=x.get('food-cook-quantity');portions.value='1';portions.oninput();
   assert.equal(x.get('food-cook').disabled,!fresh);
   assert.match(x.get('food-cook-note').textContent,fresh?/Tiempo de preparación/:/Repón el ingrediente/);
   if(!fresh)assert.doesNotMatch(x.get('food-cook-note').textContent,/menos raciones/);
   assert.deepEqual(x.state(),start);
  }finally{x.dispose();}
 }
});
test('food shortage notice is visible across views and does not create abstract meals',()=>{
 const start=createMinuteGame({profile:'basic',food:true,week:Array.from({length:7},()=>Array(24).fill('eat'))});
 start.food.mode='manual';start.needs.satiety=10*6000;
 const x=session({state:start});
 try{
  x.click('tab-profile');assert.equal(x.get('food-alert').hidden,false);
  assert.match(x.get('food-alert').textContent,/Hambre alta y sin raciones/);
  x.click('hour');x.drain();assert.equal(x.state().timeline.minute,60);
  assert.equal(x.state().food.eaten,0);assert.equal(x.state().moneyCents,'45000');
  x.click('tab-journal');assert.match(x.get('summary').textContent,/Bloques sin raciones: 1/);
 }finally{x.dispose();}
});

test('walking mode displays estimates and exact moving marker, then redirects from the road',()=>{
 const x=session({state:createMinuteGame({profile:'basic'})});
 try{
  x.click('tab-settings');x.click('mobility-enable');
  assert.match(x.get('mobility-status').textContent,/Red peatonal activa/);
  x.click('tab-world');x.click('place-work');
  assert.match(x.get('travel-quote').textContent,/960 m · 12 min a pie/);
  x.click('travel');x.click('plus5');x.drain();
  assert.equal(x.state().place,null);assert.match(x.get('place').textContent,/Vía pública/);
  assert.equal(x.get('walker').hidden,false);
  assert.equal(x.get('walker').style.left,(20+52*400/960)+'%');
  assert.equal(x.get('place-home').getAttribute('aria-current'),null);
  assert.match(x.get('remaining').textContent,/560 m a pie/);
  x.click('place-home');assert.match(x.get('travel-quote').textContent,/400 m · 5 min a pie/);
  x.click('redirect');assert.equal(x.state().timeline.activity.end,10);
  x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,10);assert.equal(x.state().place,'home');
  assert.equal(x.get('walker').hidden,true);
  assert.equal(x.get('place-home').getAttribute('aria-current'),'location');
 }finally{x.dispose();}
});
test('roadside cancellation is visible and survives browser reload',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true})});
 x.click('place-work');x.click('travel');x.click('plus5');x.drain();x.click('cancel');
 const before=x.state();x.dispose();
 const y=session({data:x.data});
 try{
  assert.deepEqual(y.state(),before);assert.equal(y.get('walker').hidden,false);
  assert.match(y.get('location').textContent,/vía pública/i);
  y.get('action').value='eat';y.get('action').onchange();
  assert.equal(y.get('start').disabled,true);
  y.click('place-work');assert.match(y.get('travel-quote').textContent,/560 m · 7 min/);
  y.click('travel');y.click('finish');y.drain();
  assert.equal(y.state().place,'work');assert.equal(y.state().timeline.minute,12);
 }finally{y.dispose();}
});

test('new and reset browser games start with physical walking and real route duration',()=>{
 const x=session();
 try{
  assert.deepEqual(x.state().mobility.position,{node:'home'});
  assert.equal(x.get('mobility-enable').hidden,true);
  x.click('place-gym');assert.match(x.get('travel-quote').textContent,/1280 m · 16 min a pie · Llegada: Martes 00:16/);
  assert.equal(x.get('walk-preview').getAttribute('points'),'20,25 46,48 72,72');
  x.click('travel');x.click('plus5');x.drain();
  assert.equal(x.state().place,null);assert.equal(x.get('place-home').getAttribute('aria-current'),null);
  assert.equal(x.get('walk-done').getAttribute('points'),'20,25 36.25,39.375');
  assert.equal(x.get('walk-ahead').getAttribute('points'),'36.25,39.375 46,48 72,72');
  assert.equal(x.get('walk-preview').getAttribute('points'),'');
  assert.match(x.get('remaining').textContent,/11 min restantes/);
  x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,16);assert.equal(x.state().place,'gym');
  assert.equal(x.get('place-gym').getAttribute('aria-current'),'location');
  assert.equal(x.get('walk-done').getAttribute('points'),'');
  assert.equal(x.get('walk-ahead').getAttribute('points'),'');
  assert.match(x.get('summary').textContent,/Caminado: 0,88 km/);
  x.click('tab-settings');x.click('reset');
  assert.deepEqual(x.state().mobility.position,{node:'home'});
  assert.equal(x.state().timeline.minute,0);assert.equal(x.state().food.mode,'automatic');
 }finally{x.dispose();}
});
test('alternative route preview never alters the active route before confirmation',()=>{
 const x=session();
 try{
  x.click('place-gym');x.click('travel');x.click('plus5');x.drain();
  const before=x.state(),ahead=x.get('walk-ahead').getAttribute('points');
  x.click('place-home');
  assert.equal(x.get('walk-preview').getAttribute('points'),'36.25,39.375 20,25');
  assert.match(x.get('travel-quote').textContent,/400 m · 5 min a pie/);
  assert.equal(x.get('walk-ahead').getAttribute('points'),ahead);
  assert.deepEqual(x.state(),before);
  x.click('redirect');
  assert.equal(x.get('walk-preview').getAttribute('points'),'');
  assert.equal(x.get('walk-ahead').getAttribute('points'),'36.25,39.375 20,25');
  x.click('finish');x.drain();
  assert.equal(x.state().place,'home');assert.equal(x.state().timeline.minute,10);
 }finally{x.dispose();}
});
test('old saved fixed-duration travel remains unchanged until explicitly enabled',()=>{
 const old=createMinuteGame({profile:'basic'});delete old.mobility;
 const x=session({state:old});
 try{
  assert.deepEqual(x.state(),old);assert.equal(x.get('walk-overlay').style.display,'none');
  assert.equal(x.get('mobility-enable').hidden,false);
  x.click('place-work');x.click('travel');x.click('plus5');x.drain();
  assert.equal(x.get('mobility-enable').disabled,true);
  assert.equal(x.state().place,'home');assert.equal(x.state().timeline.activity.end,30);
  x.click('finish');x.drain();x.click('tab-settings');x.click('mobility-enable');
  assert.deepEqual(x.state().mobility.position,{node:'work'});
  assert.equal(x.state().timeline.minute,30);assert.equal(x.get('walk-overlay').style.display,'');
 }finally{x.dispose();}
});

test('manual bicycle purchase and travel update the map, wallet and availability',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,place:'work'})});
 try{
  assert.equal(x.get('travel-mode').disabled,false);
  assert.equal(x.get('travel-mode').children.find(o=>o.value==='bike').disabled,true);
  assert.equal(x.get('bicycle-marker').hidden,true);
  x.click('tab-economy');assert.match(x.get('bicycle-info').textContent,/120,00 €/);
  x.click('bicycle-buy');assert.equal(x.state().timeline.activity.id,'bicycle.buy');
  assert.equal(x.state().moneyCents,'45000');assert.equal(x.get('bicycle-marker').hidden,true);
  x.click('finish');x.drain();assert.equal(x.state().moneyCents,'33000');
  assert.equal(x.get('bicycle-marker').hidden,false);assert.equal(x.get('bicycle-buy').disabled,true);
  x.click('tab-world');x.click('place-gym');
  x.get('travel-mode').value='bike';x.get('travel-mode').onchange();
  assert.match(x.get('travel-quote').textContent,/880 m · 4 min en bicicleta/);
  x.click('travel');assert.equal(x.get('bicycle-marker').hidden,true);
  assert.equal(x.get('travel-mode').disabled,true);
  assert.match(x.get('remaining').textContent,/880 m en bicicleta/);
  x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,14);assert.equal(x.state().place,'gym');
  assert.equal(x.get('bicycle-marker').hidden,false);
  assert.equal(x.get('bicycle-marker').style.left,'72%');
  assert.match(x.get('summary').textContent,/Bicicleta: 0,88 km/);
  x.get('travel-mode').value='walk';x.get('travel-mode').onchange();
  x.click('place-home');x.click('travel');x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,30);assert.equal(x.state().place,'home');
  assert.match(x.get('bicycle-status').textContent,/Bicicleta aparcada: Dojo/);
  assert.equal(x.get('travel-mode').disabled,false);
  assert.equal(x.get('travel-mode').children.find(o=>o.value==='bike').disabled,true);
  assert.equal(x.get('travel-mode').value,'walk');
  assert.equal(x.get('bicycle-marker').style.left,'72%');
  x.click('place-gym');x.click('travel');x.click('finish');x.drain();
  assert.equal(x.get('travel-mode').disabled,false);
  assert.equal(x.state().timeline.minute,46);
 }finally{x.dispose();}
});
test('bicycle position and in-progress mode survive reload and cancellation',()=>{
 const start=createMinuteGame({profile:'basic',walking:true,place:'work'});
 const x=session({state:start});
 x.click('bicycle-buy');x.click('finish');x.drain();
 x.click('place-gym');x.get('travel-mode').value='bike';x.get('travel-mode').onchange();
 x.click('travel');x.click('plus1');x.drain();
 const before=x.state();x.dispose();
 const y=session({data:x.data});
 try{
  assert.deepEqual(y.state(),before);
  assert.equal(y.get('travel-mode').value,'bike');
  assert.equal(y.get('bicycle-marker').hidden,true);
  assert.match(y.get('remaining').textContent,/640 m en bicicleta/);
  y.click('cancel');
  assert.equal(y.state().place,null);
  assert.deepEqual(y.state().mobility.bicycle.position,{edge:'work:gym',offset:240});
  assert.equal(y.get('bicycle-marker').hidden,false);
  assert.equal(y.get('bicycle-marker').style.left,'72%');
  assert.equal(y.get('bicycle-marker').style.top,y.get('walker').style.top);
  assert.equal(y.get('travel-mode').disabled,false);
  assert.match(y.get('bicycle-status').textContent,/Bicicleta disponible/);
 }finally{y.dispose();}
});

test('automatic transport preference persists independently of the manual travel selector',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,place:'work'})});
 x.click('bicycle-buy');x.click('finish');x.drain();
 x.click('tab-settings');
 try{
  assert.equal(x.get('auto-transport').value,'auto');
  assert.match(x.get('auto-transport-info').textContent,/ahorre tiempo/);
  const before=x.state();
  x.get('auto-transport').value='walk';x.get('auto-transport').onchange();
  assert.equal(x.state().mobility.preference,'walk');
  assert.equal(x.state().timeline.minute,before.timeline.minute);assert.equal(x.state().moneyCents,before.moneyCents);
  assert.match(x.get('auto-transport-info').textContent,/siempre irán a pie/);
  x.click('tab-world');x.get('travel-mode').value='bike';x.get('travel-mode').onchange();
  assert.equal(x.get('travel-mode').value,'bike');
  assert.equal(x.state().mobility.preference,'walk');
 }finally{x.dispose();}
 const y=session({data:x.data});
 try{
  assert.equal(y.get('auto-transport').value,'walk');
  assert.equal(y.get('travel-mode').value,'walk');
  assert.equal(y.state().mobility.preference,'walk');
  y.click('tab-settings');y.get('auto-transport').value='auto';y.get('auto-transport').onchange();
  assert.equal(y.state().mobility.preference,'auto');
 }finally{y.dispose();}
});
test('automatic advance uses the bicycle from its real location and arrives before work',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));week[1][1]='work';
 const x=session({state:createMinuteGame({profile:'basic',walking:true,place:'work',week})});
 try{
  x.click('bicycle-buy');x.click('finish');x.drain();
  x.click('place-home');x.get('travel-mode').value='bike';x.get('travel-mode').onchange();
  x.click('travel');x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,14);
  x.get('travel-mode').value='walk';x.get('travel-mode').onchange();
  x.click('hour');x.drain();
  assert.equal(x.state().timeline.minute,74);
  assert.equal(x.state().place,'work');assert.equal(x.state().timeline.activity.id,'work');
  assert.equal(x.state().moneyCents,'33210');
  assert.deepEqual(x.state().mobility.bicycle.position,{node:'work'});
  assert.match(x.get('summary').textContent,/14 min remunerados/);
  assert.match(x.get('summary').textContent,/Bicicleta: 0,96 km/);
  assert.equal(x.get('auto-transport').disabled,true);
 }finally{x.dispose();}
});

test('car purchase, refuelling and parking restrictions work through the browser adapter',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work'});s.moneyCents='300000';
 const x=session({state:s});
 try{
  x.click('tab-economy');assert.match(x.get('car-info').textContent,/2[.\s]?400,00 €/);
  assert.equal(x.get('car-buy').disabled,false);x.click('car-buy');x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,30);assert.equal(x.state().moneyCents,'60000');
  assert.match(x.get('car-status').textContent,/5,00 L/);
  assert.equal(x.get('car-buy').disabled,true);
  x.get('car-litres').value='36';x.get('car-litres').onchange();
  assert.equal(x.get('car-refuel').disabled,true);assert.match(x.get('car-fuel-quote').textContent,/capacidad/);
  x.get('car-litres').value='10';x.get('car-litres').onchange();
  assert.equal(x.get('car-refuel').disabled,false);assert.match(x.get('car-fuel-quote').textContent,/16,00 €/);
  x.click('car-refuel');x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,35);assert.equal(x.state().moneyCents,'58400');
  assert.equal(x.state().mobility.car.fuelMicrolitres,15000000);
  x.click('tab-world');x.click('place-park');
  x.get('travel-mode').value='car';x.get('travel-mode').onchange();
  assert.equal(x.get('travel').disabled,true);assert.match(x.get('travel-quote').textContent,/No se puede aparcar/);
  assert.equal(x.get('walk-preview').getAttribute('points'),'');
  const parked=x.state();
  x.click('place-gym');assert.match(x.get('travel-quote').textContent,/880 m · 3 min en coche/);
  assert.match(x.get('travel-quote').textContent,/0,066 L del depósito · Sin cargo directo/);
  assert.equal(x.get('travel').getAttribute('aria-describedby'),'m-travel-quote');
  assert.deepEqual(x.state(),parked);
  x.click('travel');assert.equal(x.get('car-marker').hidden,true);
  x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,38);assert.equal(x.state().place,'gym');
  assert.equal(x.state().mobility.car.fuelMicrolitres,14934000);assert.equal(x.get('car-marker').hidden,false);
  assert.match(x.get('summary').textContent,/Coche: 0,88 km · Combustible:/);
  x.get('travel-mode').value='walk';x.get('travel-mode').onchange();
  x.click('place-home');x.click('travel');x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,54);assert.equal(x.state().place,'home');
  assert.match(x.get('car-status').textContent,/Coche estacionado: Dojo/);
  assert.equal(x.get('travel-mode').disabled,false);assert.equal(x.get('travel-mode').children.find(o=>o.value==='car').disabled,true);assert.equal(x.get('car-marker').style.left,'72%');
 }finally{x.dispose();}
});
test('insufficient car fuel offers walking without changing the saved trip or balance',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work'});s.moneyCents='300000';
 const w=session({state:s});w.click('car-buy');w.click('finish');w.drain();
 const parked=w.state();w.dispose();parked.mobility.car=consumeCarFuel(parked.mobility.car,65800);
 const x=session({state:parked});
 try{
  x.click('place-gym');x.get('travel-mode').value='car';x.get('travel-mode').onchange();
  assert.equal(x.get('travel').disabled,true);
  assert.match(x.get('travel-quote').textContent,/No hay combustible.*Puedes elegir A pie/);
  assert.deepEqual(x.state(),parked);
  x.get('travel-mode').value='walk';x.get('travel-mode').onchange();
  assert.equal(x.get('travel').disabled,false);
  assert.doesNotMatch(x.get('travel-quote').textContent,/depósito|cargo/i);
  assert.deepEqual(x.state(),parked);
 }finally{x.dispose();}
});
test('in-progress car save reload preserves exact fuel and blocks illegal redirection',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work'});s.moneyCents='300000';
 const x=session({state:s});x.click('car-buy');x.click('finish');x.drain();
 x.click('place-gym');x.get('travel-mode').value='car';x.get('travel-mode').onchange();
 x.click('travel');x.click('plus1');x.drain();
 const before=x.state();x.dispose();
 const y=session({data:x.data});
 try{
  assert.deepEqual(y.state(),before);assert.equal(y.get('travel-mode').value,'car');
  assert.equal(y.get('destination').value,'gym');
  assert.equal(y.get('redirect').disabled,true);
  assert.equal(y.get('car-marker').hidden,true);assert.match(y.get('remaining').textContent,/480 m en coche/);
  y.click('place-park');assert.equal(y.get('redirect').disabled,true);
  assert.match(y.get('travel-quote').textContent,/No se puede aparcar/);
  assert.notEqual(y.get('walk-ahead').getAttribute('points'),'');assert.deepEqual(y.state(),before);
  y.click('place-work');assert.match(y.get('travel-quote').textContent,/400 m · 1 min en coche/);
  y.click('redirect');y.click('finish');y.drain();
  assert.equal(y.state().place,'work');assert.equal(y.state().timeline.minute,32);
  assert.equal(y.state().mobility.car.fuelMicrolitres,4940000);
  assert.equal(y.get('car-marker').hidden,false);
 }finally{y.dispose();}
});
test('new game and reset never grant a free car, and insufficient purchase funds are visible',()=>{
 const x=session();
 try{
  assert.equal(x.state().mobility.car,undefined);assert.equal(x.get('car-marker').hidden,true);
  assert.equal(x.get('car-buy').disabled,true);
  x.click('place-work');x.click('travel');x.click('finish');x.drain();
  assert.equal(x.state().place,'work');assert.equal(x.get('car-buy').disabled,true);
  assert.equal(x.get('car-refuel').disabled,true);assert.match(x.get('car-info').textContent,/Sin coche/);
  x.click('tab-settings');x.click('reset');
  assert.equal(x.state().mobility.car,undefined);assert.equal(x.state().moneyCents,'45000');
 }finally{x.dispose();}
});

test('preferred car setting persists independently of manual transport and drives at the scheduled departure',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));week[1][1]='work';
 const s=createMinuteGame({profile:'basic',walking:true,place:'work',week});s.moneyCents='300000';
 const x=session({state:s});
 x.click('car-buy');x.click('finish');x.drain();
 x.click('place-home');x.get('travel-mode').value='car';x.get('travel-mode').onchange();
 x.click('travel');x.click('finish');x.drain();
 assert.equal(x.state().timeline.minute,33);
 x.click('tab-settings');
 x.get('auto-transport').value='prefer_car';x.get('auto-transport').onchange();
 assert.equal(x.state().mobility.preference,'prefer_car');
 assert.match(x.get('auto-transport-info').textContent,/Se preferirá el coche/);
 x.get('travel-mode').value='walk';x.get('travel-mode').onchange();
 assert.equal(x.state().mobility.preference,'prefer_car');
 const data=x.data;x.dispose();
 const y=session({data});
 try{
  assert.equal(y.get('auto-transport').value,'prefer_car');
  assert.equal(y.get('travel-mode').value,'walk');
  y.click('hour');y.drain();
  assert.equal(y.state().timeline.minute,93);assert.equal(y.state().place,'work');
  assert.equal(y.state().timeline.activity.id,'work');assert.equal(y.state().moneyCents,'60495');
  assert.equal(y.state().mobility.car.fuelMicrolitres,4856000);
  assert.match(y.get('summary').textContent,/33 min remunerados/);
  assert.match(y.get('summary').textContent,/Coche: 0,96 km/);
  assert.equal(y.get('auto-transport').disabled,true);
 }finally{y.dispose();}
});
test('automatic preference text distinguishes the parked vehicles and explicit walking fallback',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work'});s.moneyCents='300000';
 const x=session({state:s});
 try{
  x.click('car-buy');x.click('finish');x.drain();
  x.click('place-home');x.click('travel');x.click('finish');x.drain();
  x.click('tab-settings');x.get('auto-transport').value='prefer_car';x.get('auto-transport').onchange();
  assert.match(x.get('auto-transport-info').textContent,/Coche estacionado en otro lugar/);
  assert.match(x.get('auto-transport-info').textContent,/combustible para regresar/);
  assert.equal(x.get('travel-mode').disabled,false);
  assert.equal(x.get('travel-mode').children.find(o=>o.value==='car').disabled,true);
  x.get('auto-transport').value='walk';x.get('auto-transport').onchange();
  assert.match(x.get('auto-transport-info').textContent,/siempre irán a pie/);
  assert.deepEqual(x.state().mobility.car.position,{node:'work'});
 }finally{x.dispose();}
});

test('automatic refuel settings are opt-in, persist, and charge the configured allowance only at completion',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work',week:Array.from({length:7},()=>Array(24).fill('rest'))});
 s.moneyCents='300000';
 const started=executeMinuteCommand(s,{type:'activity.start',id:'car.buy'});
 assert.ok(started.ok);
 const bought=executeMinuteCommand(started.state,{type:'advance',minutes:30});
 assert.ok(bought.ok);
 bought.state.mobility.car=consumeCarFuel(bought.state.mobility.car,40000);
 const x=session({state:bought.state});
 try{
  x.click('tab-economy');
  assert.equal(x.get('auto-fuel-mode').value,'manual');assert.equal(x.get('auto-fuel-budget').value,'16,00');
  x.get('auto-fuel-mode').value='auto';x.get('auto-fuel-budget').value='3,20';x.click('auto-fuel-save');
  assert.equal(x.state().mobility.fuelPolicy.enabled,true);
  assert.equal(x.state().mobility.fuelPolicy.budgetCents,'320');
  assert.equal(x.state().timeline.minute,30);assert.equal(x.state().moneyCents,'60000');
  assert.match(x.get('auto-fuel-info').textContent,/Repostaje automático activo/);
  assert.match(x.get('auto-fuel-info').textContent,/126,00 €/);
  x.click('plus1');x.drain();
  assert.equal(x.state().timeline.activity.id,'car.refuel');assert.equal(x.state().timeline.activity.automaticFuel,true);
  assert.equal(x.state().moneyCents,'60000');assert.equal(x.get('auto-fuel-save').disabled,true);
  x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,35);assert.equal(x.state().moneyCents,'59680');
  assert.equal(x.state().mobility.car.fuelMicrolitres,4000000);
  assert.match(x.get('auto-fuel-info').textContent,/Gastado esta semana: 3,20 € de 3,20 €/);
  assert.match(x.get('summary').textContent,/Repostaje automático: 3,20 €/);
 }finally{x.dispose();}
 const y=session({data:x.data});
 try{
  assert.equal(y.get('auto-fuel-mode').value,'auto');assert.equal(y.get('auto-fuel-budget').value,'3,20');
  assert.match(y.get('auto-fuel-info').textContent,/Gastado esta semana: 3,20 €/);
  y.get('auto-fuel-budget').value='-1';y.click('auto-fuel-save');
  assert.equal(y.state().mobility.fuelPolicy.budgetCents,'320');
  assert.match(y.get('status').textContent,/no válida/);
  y.click('tab-settings');y.get('auto-transport').value='walk';y.get('auto-transport').onchange();
  assert.match(y.get('auto-fuel-info').textContent,/siempre a pie suspende/);
 }finally{y.dispose();}
});
test('new game and reset leave automatic fuel disabled and never grant a car',()=>{
 const x=session();
 try{
  assert.equal(x.get('auto-fuel-mode').value,'manual');
  assert.equal(x.get('auto-fuel-save').disabled,true);
  assert.match(x.get('auto-fuel-info').textContent,/Compra un coche/);
  x.click('tab-settings');x.click('reset');
  assert.equal(x.state().mobility.car,undefined);
  assert.equal(x.get('auto-fuel-mode').value,'manual');
  assert.equal(x.get('auto-fuel-budget').value,'16,00');
 }finally{x.dispose();}
});

test('bus is available without property and shows exact schedule, paid boarding and intermediate stop cancellation',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,minute:355});
 const x=session({state:s});
 try{
  assert.equal(x.get('travel-mode').disabled,false);
  assert.equal(x.get('bus-line').getAttribute('points'),'20,25 72,25 46,48 72,72');
  assert.match(x.get('place-home').getAttribute('aria-label'),/Parada L1/);
  x.click('place-gym');x.get('travel-mode').value='bus';x.get('travel-mode').onchange();
  assert.equal(x.get('travel').getAttribute('aria-describedby'),'m-travel-quote m-bus-info');
  assert.match(x.get('travel-quote').textContent,/2240 m · 14 min en autobús y a pie · Llegada: Martes 06:09/);
  assert.match(x.get('bus-info').textContent,/Subida: Casa.*06:00.*Espera: 5 min.*Autobús: 9 min.*Billete: 1,50 €/);
  assert.equal(x.state().timeline.minute,355);assert.equal(x.state().moneyCents,'45000');
  x.click('travel');assert.match(x.get('remaining').textContent,/Esperando en la parada/);
  assert.equal(x.get('redirect').hidden,true);assert.equal(x.get('cancel').disabled,false);
  x.click('plus5');x.drain();assert.equal(x.state().timeline.minute,360);
  assert.equal(x.state().moneyCents,'45000');assert.match(x.get('bus-info').textContent,/pendiente de subir/);
  x.click('plus1');x.drain();assert.equal(x.state().timeline.minute,361);
  assert.equal(x.state().moneyCents,'44850');assert.match(x.get('bus-info').textContent,/pagado/);
  assert.match(x.get('remaining').textContent,/A bordo/);assert.equal(x.get('cancel').disabled,true);
  assert.equal(x.get('walker').className,'walking-marker transit-marker');
  x.click('plus1');x.drain();x.click('plus1');x.drain();
  assert.equal(x.state().timeline.minute,363);assert.equal(x.get('cancel').disabled,false);
  assert.match(x.get('remaining').textContent,/En una parada/);
  x.click('cancel');assert.equal(x.state().place,'work');assert.equal(x.state().moneyCents,'44850');
 }finally{x.dispose();}
});
test('mixed bus trip reloads its paid ticket, then completes the walking connection with no second fare',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,minute:360})});
 x.click('place-park');x.get('travel-mode').value='bus';x.get('travel-mode').onchange();
 assert.match(x.get('bus-info').textContent,/Bajada: Biblioteca 06:06.*A pie: 8 min/);
 x.click('travel');x.click('plus5');x.drain();
 const before=x.state();x.dispose();
 const y=session({data:x.data});
 try{
  assert.deepEqual(y.state(),before);assert.equal(y.get('travel-mode').value,'bus');
  assert.match(y.get('bus-info').textContent,/pagado/);assert.equal(y.get('cancel').disabled,true);
  y.click('finish');y.drain();
  assert.equal(y.state().place,'park');assert.equal(y.state().timeline.minute,374);assert.equal(y.state().moneyCents,'44850');
  assert.match(y.get('summary').textContent,/Caminado: 0,64 km/);
  assert.match(y.get('summary').textContent,/Autobús: 0,32 km · Espera: 0 min · A bordo: 1 min · Billetes: 0,00 €/);
  assert.equal(y.get('place-park').getAttribute('aria-current'),'location');
 }finally{y.dispose();}
});
test('no service and unaffordable tickets are shown without starting a trip or changing the clock',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,minute:0})});
 try{
  x.click('place-gym');x.get('travel-mode').value='bus';x.get('travel-mode').onchange();
  assert.equal(x.get('travel').disabled,true);assert.match(x.get('travel-quote').textContent,/No hay autobús disponible/);
  assert.equal(x.state().timeline.minute,0);assert.equal(x.state().moneyCents,'45000');
  x.get('travel-mode').value='walk';x.get('travel-mode').onchange();
  assert.equal(x.get('travel').disabled,false);
 }finally{x.dispose();}
 const s=createMinuteGame({profile:'basic',walking:true,minute:360});s.moneyCents='149';
 const y=session({state:s});
 try{
  y.click('place-gym');y.get('travel-mode').value='bus';y.get('travel-mode').onchange();
  assert.equal(y.get('travel').disabled,true);
  assert.equal(y.get('travel').getAttribute('aria-describedby'),'m-travel-quote');
  assert.match(y.get('travel-quote').textContent,/billete de 1,50 €.*A pie/);
  const before=y.state();
  assert.equal(before.timeline.minute,360);assert.equal(before.moneyCents,'149');
  y.get('travel-mode').value='walk';y.get('travel-mode').onchange();
  assert.equal(y.get('travel').disabled,false);
  assert.equal(y.get('travel').getAttribute('aria-describedby'),'m-travel-quote');
  assert.deepEqual(y.state(),before);
 }finally{y.dispose();}
});

test('automatic bus allowance is opt-in and catches the actual departure before work',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));week[1][7]='work';
 const x=session({state:createMinuteGame({profile:'basic',walking:true,minute:397,week})});
 try{
  x.click('tab-settings');
  assert.equal(x.get('auto-bus-mode').value,'manual');assert.equal(x.get('auto-bus-budget').value,'12,00');
  x.get('auto-bus-mode').value='auto';x.get('auto-bus-budget').value='1,50';x.click('auto-bus-save');
  assert.equal(x.state().mobility.busPolicy.enabled,true);
  assert.equal(x.state().mobility.busPolicy.budgetCents,'150');
  assert.equal(x.state().timeline.minute,397);assert.equal(x.state().moneyCents,'45000');
  assert.match(x.get('auto-bus-info').textContent,/Autobús automático permitido/);
  x.click('plus5');x.drain();
  assert.equal(x.state().timeline.minute,402);assert.equal(x.state().timeline.activity.route.mode,'bus');
  assert.equal(x.state().timeline.activity.automaticTransit,true);
  assert.equal(x.state().timeline.activity.transitFarePaid,true);
  assert.equal(x.state().moneyCents,'44850');assert.equal(x.get('auto-bus-save').disabled,true);
  assert.match(x.get('summary').textContent,/Billetes automáticos: 1,50 €/);
  assert.match(x.get('auto-bus-info').textContent,/Gastado esta semana: 1,50 € de 1,50 €/);
 }finally{x.dispose();}
 const y=session({data:x.data});
 try{
  assert.equal(y.get('auto-bus-mode').value,'auto');assert.equal(y.get('auto-bus-budget').value,'1,50');
  assert.equal(y.state().timeline.activity.transitFarePaid,true);
  y.click('finish');y.drain();
  assert.equal(y.state().timeline.minute,403);assert.equal(y.state().place,'work');assert.equal(y.state().moneyCents,'44850');
  assert.equal(y.state().mobility.busPolicy.spentCents,'150');
  assert.match(y.get('summary').textContent,/Billetes: 0,00 €/);
  y.get('auto-bus-budget').value='-1';y.click('auto-bus-save');
  assert.equal(y.state().mobility.busPolicy.budgetCents,'150');
  y.get('auto-transport').value='walk';y.get('auto-transport').onchange();
  assert.match(y.get('auto-bus-info').textContent,/siempre a pie suspende/);
 }finally{y.dispose();}
});
test('new and reset games do not authorize automatic fares or affect manual bus access',()=>{
 const x=session();
 try{
  assert.equal(x.get('auto-bus-mode').value,'manual');assert.equal(x.get('auto-bus-save').disabled,false);
  assert.equal(x.get('travel-mode').children.find(o=>o.value==='bus').disabled,false);
  x.get('auto-bus-mode').value='auto';x.click('auto-bus-save');assert.equal(x.state().mobility.busPolicy.enabled,true);
  x.click('tab-settings');x.click('reset');
  assert.equal(x.state().mobility.busPolicy,undefined);
  assert.equal(x.get('auto-bus-mode').value,'manual');assert.equal(x.get('auto-bus-budget').value,'12,00');
 }finally{x.dispose();}
});

test('optional autonomous population activates without advancing time and never reveals Sara in her separate home',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true})});
 try{
  x.click('tab-settings');
  assert.match(x.get('population-status').textContent,/aún no tienen rutinas/);
  assert.equal(x.get('population-enable').disabled,false);
  x.click('population-enable');
  assert.equal(x.state().timeline.minute,0);assert.equal(x.state().moneyCents,'45000');
  assert.equal(x.get('population-enable').hidden,true);
  assert.match(x.get('population-status').textContent,/2 personajes/);
  assert.match(x.get('nearby-npcs').textContent,/Elena/);
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/Sara/);
  x.click('tab-contacts');x.click('contact-f');
  assert.match(x.get('contact-info').textContent,/No sabes dónde está ahora/);
  x.click('contact-back');x.click('contact-m');
  assert.match(x.get('contact-info').textContent,/Está cerca de ti/);
  const before=x.state();x.click('tab-world');x.click('place-school');x.click('map-plus');x.click('map-right');
  assert.deepEqual(x.state(),before);
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/Sara/);
 }finally{x.dispose();}
});
test('local NPC marker follows physical walking position and survives reload without camera-dependent simulation',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,population:true,minute:480})});
 x.click('place-work');x.click('travel');x.click('plus5');x.drain();
 const before=x.state();
 try{
  assert.equal(before.timeline.minute,485);assert.equal(before.population.actors.m.place,null);
  assert.match(x.get('nearby-npcs').textContent,/Elena.*En la calle/);
  assert.equal(x.get('npc-m').hidden,false);assert.equal(x.get('npc-f').hidden,true);
  assert.equal(x.get('npc-m').style.left,x.get('walker').style.left);
  x.click('map-plus');x.click('map-right');assert.deepEqual(x.state(),before);
 }finally{x.dispose();}
 const y=session({data:x.data});
 try{
  assert.deepEqual(y.state(),before);assert.equal(y.get('npc-m').hidden,false);
  y.click('finish');y.drain();
  assert.equal(y.state().timeline.minute,492);assert.equal(y.state().place,'work');
  assert.match(y.get('nearby-npcs').textContent,/Elena.*En este lugar/);
  assert.equal(y.get('npc-m').hidden,true);
  y.click('tab-contacts');y.click('contact-m');assert.match(y.get('contact-info').textContent,/Está cerca de ti/);
 }finally{y.dispose();}
});
test('reset and old saves keep autonomous population opt-in and do not recreate actors on reload',()=>{
 const x=session();
 try{
  assert.equal(x.state().population,undefined);
  x.click('tab-settings');x.click('population-enable');
  x.click('plus5');x.drain();const saved=x.state();
  assert.equal(saved.timeline.minute,5);
  x.dispose();
  const y=session({data:x.data});
  try{assert.deepEqual(y.state(),saved);y.click('tab-settings');y.click('reset');assert.equal(y.state().population,undefined);assert.equal(y.state().timeline.minute,0);}
  finally{y.dispose();}
 }finally{x.dispose();}
});

test('local contact opens a shared conversation and records actual time in contact history',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 const x=session({state:createMinuteGame({profile:'learning',walking:true,population:true,minute:1140,week})});
 try{
  x.click('nearby-m');
  assert.equal(x.get('view-contacts').hidden,false);
  assert.match(x.get('contact-info').textContent,/Elena/);
  assert.match(x.get('talk-status').textContent,/Disponible hasta 15 min/);
  assert.equal(x.get('talk-start').disabled,false);
  x.get('talk-duration').value='10';x.get('talk-duration').onchange();
  x.click('talk-start');
  assert.equal(x.state().timeline.minute,1140);assert.equal(x.state().moneyCents,'45000');
  assert.equal(x.state().timeline.activity.id,'conversation');
  assert.equal(x.state().population.actors.m.activity.id,'conversation');
  assert.match(x.get('active').textContent,/Conversar con Elena/);
  assert.equal(x.get('talk-start').disabled,true);
  x.click('plus5');x.drain();
  assert.equal(x.state().timeline.minute,1145);
  assert.equal(x.state().encounters.active.end,1150);
  assert.deepEqual(x.state().encounters.history,{});
  x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,1150);
  assert.equal(x.state().timeline.activity,null);assert.equal(x.state().population.actors.m.activity,null);
  assert.equal(x.state().moneyCents,'45000');
  assert.match(x.get('contact-info').textContent,/Última conversación: día 1 · 19:10/);
  assert.match(x.get('contact-info').textContent,/Conversaciones: 1 · 10 min compartidos/);
 }finally{x.dispose();}
});
test('remote, busy and unavailable contacts do not offer conversation or reveal their activity',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,population:true,minute:0})});
 try{
  const before=x.state();x.click('tab-contacts');x.click('contact-f');
  assert.equal(x.get('talk-start').disabled,true);
  assert.match(x.get('talk-status').textContent,/Debéis coincidir físicamente/);
  assert.match(x.get('contact-info').textContent,/No sabes dónde está ahora/);
  x.click('talk-start');assert.deepEqual(x.state(),before);
  x.click('contact-back');x.click('contact-m');
  assert.equal(x.get('talk-start').disabled,true);
  assert.match(x.get('talk-status').textContent,/Ahora no está disponible/);
  x.click('talk-start');assert.deepEqual(x.state(),before);
 }finally{x.dispose();}
});
test('reloading a shared conversation and cancelling releases both participants and preserves partial contact history',()=>{
 const x=session({state:createMinuteGame({profile:'learning',walking:true,population:true,minute:1140})});
 x.click('nearby-m');x.get('talk-duration').value='15';x.get('talk-duration').onchange();
 x.click('talk-start');x.click('plus5');x.drain();
 const before=x.state();x.dispose();
 const y=session({data:x.data});
 try{
  assert.deepEqual(y.state(),before);assert.match(y.get('active').textContent,/Conversar con Elena/);
  y.click('cancel');
  assert.equal(y.state().timeline.minute,1145);assert.equal(y.state().timeline.activity,null);
  assert.equal(y.state().population.actors.m.activity,null);
  assert.deepEqual(y.state().encounters.history.m,{sessions:1,minutes:5,lastMinute:1145});
  y.click('nearby-m');
  assert.match(y.get('contact-info').textContent,/Conversaciones: 1 · 5 min compartidos/);
  assert.equal(y.get('talk-start').disabled,false);
 }finally{y.dispose();}
});

test('contact details expose only Alex own relationship values and update after a real conversation',()=>{
 const x=session({state:createMinuteGame({profile:'learning',walking:true,population:true,minute:1140})});
 try{
  x.click('nearby-m');
  assert.match(x.get('contact-info').textContent,/Tu vínculo/);
  assert.match(x.get('contact-info').textContent,/Familia cercana · Cercanía: 78\/100 · Confianza: 82\/100/);
  assert.doesNotMatch(x.get('contact-info').textContent,/86\/100|88\/100/);
  assert.match(x.get('relationships-summary').textContent,/2 contactos · 1 cercanos/);
  const before=x.state();x.click('contact-back');x.click('contact-m');
  assert.deepEqual(x.state(),before);
  x.get('talk-duration').value='10';x.get('talk-duration').onchange();x.click('talk-start');
  x.click('finish');x.drain();
  assert.match(x.get('contact-info').textContent,/Cercanía: 80\/100 · Confianza: 83\/100/);
  assert.match(x.get('contact-info').textContent,/Contacto reciente/);
  assert.match(x.get('contact-info').textContent,/Conversaciones: 1 · 10 min compartidos/);
 }finally{x.dispose();}
});
test('legacy population can explicitly activate relationship dynamics without resetting its time or contact history',()=>{
 const s=createMinuteGame({profile:'learning',walking:true,population:true,minute:1140});
 delete s.relationships;
 const x=session({state:s});
 try{
  x.click('nearby-m');x.click('talk-start');x.click('finish');x.drain();
  assert.equal(x.state().relationships,undefined);
  assert.match(x.get('contact-info').textContent,/Conversaciones: 1 · 5 min compartidos/);
  x.click('tab-settings');
  assert.equal(x.get('relationships-enable').hidden,false);assert.equal(x.get('relationships-enable').disabled,false);
  const before=x.state();x.click('relationships-enable');
  assert.equal(x.state().timeline.minute,1145);assert.equal(x.state().moneyCents,before.moneyCents);
  assert.deepEqual(x.state().encounters,before.encounters);
  assert.equal(x.state().relationships.startedAt,1145);
  assert.equal(x.get('relationships-enable').hidden,true);
  x.click('tab-contacts');
  assert.match(x.get('contact-info').textContent,/Cercanía: 78\/100/);
  assert.match(x.get('contact-info').textContent,/Conversaciones: 1 · 5 min compartidos/);
 }finally{x.dispose();}
 const y=session({data:x.data});
 try{
  assert.equal(y.state().relationships.startedAt,1145);
  y.click('tab-settings');y.click('reset');assert.equal(y.state().relationships,undefined);
 }finally{y.dispose();}
});
test('remote contact shows projected own closeness after absence, not the NPC private feelings or location',()=>{
 const x=session({state:createMinuteGame({profile:'learning',walking:true,population:true,minute:1140})});
 try{
  x.click('tab-contacts');x.click('contact-f');
  assert.match(x.get('contact-info').textContent,/Cercanía: 65\/100 · Confianza: 68\/100/);
  assert.doesNotMatch(x.get('contact-info').textContent,/58\/100|60\/100/);
  const before=x.state();x.click('week');x.drain();
  assert.deepEqual(x.state().relationships,before.relationships);
  assert.match(x.get('contact-info').textContent,/Cercanía: 60\/100 · Confianza: 68\/100/);
  assert.match(x.get('contact-info').textContent,/Menor cercanía por el paso del tiempo/);
  assert.match(x.get('contact-info').textContent,/No sabes dónde está ahora/);
 }finally{x.dispose();}
});

test('NPC initiative opt-in pauses a fast jump and explicitly declining resumes the untouched target',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 const x=session({state:createMinuteGame({profile:'learning',walking:true,population:true,minute:1140,week})});
 try{
  x.click('tab-settings');
  assert.match(x.get('initiative-status').textContent,/desactivada/);
  assert.equal(x.get('initiative-toggle').disabled,false);
  x.click('initiative-toggle');assert.equal(x.state().initiative.enabled,true);
  assert.equal(x.state().timeline.minute,1140);assert.equal(x.get('invitation').hidden,true);
  x.click('hour');x.drain();
  assert.equal(x.state().timeline.minute,1155);
  assert.equal(x.get('invitation').hidden,false);
  assert.match(x.get('invitation-text').textContent,/Elena te propone conversar durante 10 min/);
  assert.match(x.get('status').textContent,/Salto pendiente: 45 min/);
  assert.equal(x.get('resume').disabled,true);assert.equal(x.get('plus1').disabled,true);
  const before=x.state();x.click('plus1');assert.deepEqual(x.state(),before);
  x.click('invitation-decline');
  assert.equal(x.state().initiative.pending,null);assert.equal(x.state().timeline.minute,1155);
  assert.deepEqual(x.state().relationships,before.relationships);
  assert.equal(x.get('invitation').hidden,true);assert.equal(x.get('resume').disabled,false);
  x.click('resume');x.drain();
  assert.equal(x.state().timeline.minute,1200);assert.equal(x.state().encounters,undefined);
  assert.match(x.get('summary').textContent,/1 h.*simulados/);
 }finally{x.dispose();}
});
test('pending invitation survives reload and accepting reserves a real shared encounter, not instant relationship gain',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 const x=session({state:createMinuteGame({profile:'learning',walking:true,population:true,minute:1140,week})});
 x.click('initiative-toggle');x.click('hour');x.drain();const saved=x.state();x.dispose();
 const y=session({data:x.data});
 try{
  assert.deepEqual(y.state(),saved);
  assert.equal(y.get('invitation').hidden,false);assert.equal(y.get('invitation-accept').disabled,false);
  assert.equal(y.get('auto').disabled,true);
  y.click('invitation-accept');
  assert.equal(y.state().timeline.minute,1155);assert.equal(y.state().initiative.pending,null);
  assert.equal(y.state().timeline.activity.id,'conversation');assert.equal(y.state().population.actors.m.activity.id,'conversation');
  assert.deepEqual(y.state().relationships,saved.relationships);assert.deepEqual(y.state().encounters.history,{});
  assert.match(y.get('active').textContent,/Conversar con Elena/);
  y.click('finish');y.drain();
  assert.equal(y.state().timeline.minute,1165);assert.equal(y.state().encounters.history.m.minutes,10);
  assert.equal(y.state().moneyCents,'45000');assert.equal(y.get('invitation').hidden,true);
 }finally{y.dispose();}
});
test('initiative is unavailable without dynamic relationships and reset clears authorization and pending state',()=>{
 const x=session();
 try{
  assert.equal(x.get('initiative-toggle').disabled,true);assert.equal(x.get('invitation').hidden,true);
  x.click('tab-settings');x.click('population-enable');assert.equal(x.get('initiative-toggle').disabled,false);
  x.click('initiative-toggle');assert.equal(x.state().initiative.enabled,true);
  x.click('initiative-toggle');assert.equal(x.state().initiative.enabled,false);
  x.click('reset');assert.equal(x.state().initiative,undefined);assert.equal(x.get('initiative-toggle').disabled,true);
  assert.equal(x.get('invitation').hidden,true);
 }finally{x.dispose();}
});

test('water secondary button preserves a running paid shift and records one simultaneous minute',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work'});
 s.needs.hydration=20*6000;
 const x=session({state:s});
 try{
  assert.equal(x.get('secondary-water').disabled,true);
  x.get('action').value='work';x.get('action').onchange();x.click('start');
  assert.equal(x.get('secondary-water').disabled,false);
  x.click('secondary-water');
  assert.equal(x.state().timeline.minute,0);assert.equal(x.state().timeline.activity.id,'work');
  assert.match(x.get('secondary-status').textContent,/Bebiendo agua.*1 min restantes/);
  assert.equal(x.get('secondary-water').disabled,true);
  x.click('plus1');x.drain();
  assert.equal(x.state().timeline.minute,1);assert.equal(x.state().moneyCents,'45015');
  assert.equal(x.state().timeline.activity.end,480);
  assert.equal(x.state().timeline.activity.secondary,undefined);
  assert.match(x.get('summary').textContent,/1 min simulados · 1 min remunerados/);
  assert.match(x.get('summary').textContent,/Agua simultánea: 1 min/);
  assert.equal(x.state().needs.hydration,20*6000-250+50*6000);
 }finally{x.dispose();}
});
test('contact can choose compatible conversation during paid work, reload and end only the secondary',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('work'));
 const s=createMinuteGame({profile:'learning',walking:true,population:true,place:'work',minute:540,week});
 s.population.actors.m.place='work';s.population.actors.m.mobility.position={node:'work'};
 const x=session({state:s});
 x.get('action').value='work';x.get('action').onchange();x.click('start');x.click('plus1');x.drain();
 x.click('nearby-m');assert.equal(x.get('talk-start').disabled,true);
 x.get('talk-mode').value='secondary';x.get('talk-mode').onchange();
 assert.match(x.get('talk-status').textContent,/sin detener la actividad principal/);
 x.get('talk-duration').value='10';x.get('talk-duration').onchange();x.click('talk-start');
 assert.equal(x.state().timeline.activity.id,'work');
 assert.equal(x.state().population.actors.m.activity.id,'work');
 assert.match(x.get('secondary-status').textContent,/Conversando con Elena/);
 x.click('plus5');x.drain();
 const before=x.state();x.dispose();
 const y=session({data:x.data});
 try{
  assert.deepEqual(y.state(),before);
  assert.match(y.get('secondary-status').textContent,/Conversando con Elena.*5 min restantes/);
  const endSecondary=y.get('secondary-cancel');
  endSecondary.focus();
  endSecondary.onclick({detail:0});
  assert.equal(y.state().timeline.minute,546);assert.equal(y.state().timeline.activity.id,'work');
  assert.equal(y.state().population.actors.m.activity.id,'work');
  assert.equal(y.state().timeline.activity.secondary,undefined);
  assert.equal(y.state().population.actors.m.activity.secondary,undefined);
  assert.equal(y.state().encounters.history.m.minutes,5);
  assert.equal(y.state().moneyCents,'45090');assert.equal(y.get('secondary-cancel').hidden,true);
  assert.match(y.get('status').textContent,/Conversación terminada.*actividad principal continúa/);
  assert.equal(y.focus(),y.get('status'));
  y.click('plus5');y.drain();
  assert.equal(y.state().timeline.minute,551);assert.equal(y.state().moneyCents,'45165');
 }finally{y.dispose();}
});

test('accepting a secondary invitation rebinds the interrupted jump to the committed save before a second reload',async()=>{
 const week=Array.from({length:7},()=>Array(24).fill('work'));
 const start=createMinuteGame({profile:'learning',walking:true,population:true,place:'work',minute:540,week});
 const elena=start.population.actors.m;
 elena.place='work';elena.mobility.position={node:'work'};elena.week=structuredClone(week);
 const tab=new Map(),storage={getItem:k=>tab.get(k)??null,setItem:(k,v)=>tab.set(k,v),removeItem:k=>tab.delete(k)};
 const make=()=>createPausedJumpStorage({getStorage:()=>storage,digest:async raw=>createHash('sha256').update(raw).digest('hex')});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 const x=session({state:start,jumpStorage:make()});
 let y,z;
 try{
  x.click('initiative-toggle');x.click('initiative-secondary-toggle');
  x.get('action').value='work';x.get('action').onchange();x.click('start');
  x.click('hour');x.drain();await settle();
  assert.equal(x.state().timeline.minute,555);
  assert.equal(x.state().initiative.pending.mode,'secondary');
  assert.equal(tab.size,1);
  const old=tab.values().next().value;
  x.dispose();
  y=session({data:x.data,jumpStorage:make()});await settle();
  assert.equal(y.app.getTarget(),600);assert.equal(y.get('resume').disabled,true);
  y.click('invitation-accept');await settle();
  const accepted=y.state(), raw=x.data.get(minuteSaveKey);
  assert.equal(accepted.timeline.minute,555);assert.equal(accepted.timeline.activity.id,'work');
  assert.equal(accepted.encounters.history.m??null,null);assert.equal(y.queue.size,0);
  assert.equal(tab.size,1);assert.notEqual(tab.values().next().value,old);
  y.dispose();
  z=session({data:x.data,jumpStorage:make()});await settle();
  assert.equal(x.data.get(minuteSaveKey),raw);
  assert.deepEqual(z.state(),accepted);assert.equal(z.queue.size,0);
  assert.equal(z.app.getTarget(),600);assert.equal(z.get('resume').disabled,false);
  z.click('resume');z.drain();
  const control=executeMinuteCommand(accepted,{type:'routine.advance',minutes:45});
  assert.ok(control.ok);assert.deepEqual(z.state(),control.state);
  assert.equal(z.state().timeline.minute,600);
  assert.equal(z.state().moneyCents,'45900');
  assert.deepEqual(z.state().encounters.history.m,{sessions:1,minutes:10,lastMinute:565});
  assert.equal(tab.size,0);
 }finally{x.dispose();y?.dispose();z?.dispose();}
});

test('optional automatic hydration applies in one actual paid minute and survives settings reload',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work'});s.needs.hydration=20*6000;
 const x=session({state:s});
 try{
  x.click('tab-settings');
  assert.match(x.get('hydration-status').textContent,/solo manual/);
  x.click('hydration-toggle');assert.equal(x.state().automaticHydration,true);
  assert.equal(x.state().timeline.minute,0);assert.equal(x.state().needs.hydration,20*6000);
  assert.match(x.get('hydration-status').textContent,/activo para Alex y los NPC/);
  x.get('action').value='work';x.get('action').onchange();x.click('start');x.click('plus1');x.drain();
  assert.equal(x.state().timeline.minute,1);assert.equal(x.state().timeline.activity.end,480);
  assert.equal(x.state().moneyCents,'45015');assert.equal(x.state().needs.hydration,70*6000-250);
  assert.match(x.get('summary').textContent,/Agua automática: 1 min/);
 }finally{x.dispose();}
 const y=session({data:x.data});
 try{
  assert.equal(y.state().automaticHydration,true);y.click('hydration-toggle');
  assert.equal(y.state().automaticHydration,false);assert.equal(y.state().timeline.minute,1);
 }finally{y.dispose();}
});
test('separate opt-in enables background invitation with explicit consent and preserves paid primary activity',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('work'));
 const s=createMinuteGame({profile:'learning',walking:true,population:true,place:'work',minute:540,week});
 const m=s.population.actors.m;m.place='work';m.mobility.position={node:'work'};m.week=structuredClone(week);
 const x=session({state:s});
 try{
  x.click('tab-settings');assert.equal(x.get('initiative-secondary-toggle').disabled,true);
  x.click('initiative-toggle');assert.equal(x.get('initiative-secondary-toggle').disabled,false);
  x.click('initiative-secondary-toggle');assert.equal(x.state().initiative.duringActivities,true);
  assert.match(x.get('initiative-secondary-status').textContent,/sin parar una actividad compatible/);
  x.get('action').value='work';x.get('action').onchange();x.click('start');x.click('hour');x.drain();
  assert.equal(x.state().timeline.minute,555);assert.equal(x.state().initiative.pending.mode,'secondary');
  assert.match(x.get('invitation-text').textContent,/Elena.*10 min sin detener vuestra actividad/);
  assert.equal(x.get('hydration-toggle').disabled,true);assert.equal(x.get('resume').disabled,true);
  const before=x.state();x.click('invitation-accept');
  assert.equal(x.state().timeline.minute,555);assert.equal(x.state().timeline.activity.id,'work');
  assert.equal(x.state().timeline.activity.end,1020);
  assert.deepEqual(x.state().relationships,before.relationships);
  assert.match(x.get('secondary-status').textContent,/Conversando con Elena/);
  x.click('resume');x.drain();assert.equal(x.state().timeline.minute,600);
  assert.equal(x.state().moneyCents,'45900');assert.equal(x.state().encounters.history.m.minutes,10);
  assert.match(x.get('summary').textContent,/1 h 0 min remunerados/);
  assert.match(x.get('summary').textContent,/Conversación simultánea: 10 min/);
  assert.match(x.get('summary').textContent,/Práctica social adicional: 5 min/);
 }finally{x.dispose();}
});

test('NPC social life is opt-in and observable only when Alex physically shares their place',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 const s=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:540,week});
 for(const id of ['m','f']){
  const n=s.population.actors[id];n.place='park';n.mobility.position={node:'park'};
  n.week=Array.from({length:7},()=>Array(24).fill('social'));
 }
 const x=session({state:s});
 try{
  x.click('tab-settings');
  assert.match(x.get('npc-social-status').textContent,/No se iniciarán/);
  x.click('npc-social-toggle');
  assert.equal(x.state().npcSocial.enabled,true);assert.equal(x.state().timeline.minute,540);
  assert.equal(Object.keys(x.state().relationships.edges).length,4);
  x.click('plus5');x.drain();x.click('plus5');x.drain();x.click('plus5');x.drain();
  assert.equal(x.state().timeline.minute,555);assert.equal(x.state().npcSocial.active.end,565);
  assert.match(x.get('nearby-npcs').textContent,/Elena y Sara están conversando/);
  assert.equal(x.get('invitation').hidden,true);
  x.click('nearby-m');assert.equal(x.get('talk-start').disabled,true);
  assert.match(x.get('talk-status').textContent,/Ahora no está disponible/);
  assert.doesNotMatch(x.get('contact-info').textContent,/Sara|Conocida nueva/);
  const saved=x.state();x.dispose();
  const y=session({data:x.data});
  try{
   assert.deepEqual(y.state(),saved);
   assert.match(y.get('nearby-npcs').textContent,/Elena y Sara están conversando/);
   y.click('tab-settings');y.click('npc-social-toggle');
   assert.equal(y.state().npcSocial.enabled,false);assert.equal(y.state().npcSocial.active.end,565);
   y.click('plus5');y.drain();y.click('plus5');y.drain();
   assert.equal(y.state().timeline.minute,565);assert.equal(y.state().npcSocial.active,null);
   assert.equal(y.state().npcSocial.history.minutes,10);assert.equal(Object.keys(y.state().relationships.edges).length,6);
   assert.doesNotMatch(y.get('nearby-npcs').textContent,/están conversando/);
   y.click('nearby-m');assert.equal(y.get('talk-start').disabled,false);
  }finally{y.dispose();}
 }finally{x.dispose();}
});
test('remote NPC meetings never appear in map or contact history and do not pause a paid advance',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('work'));
 const s=createMinuteGame({profile:'learning',walking:true,population:true,place:'work',minute:540,week});
 for(const id of ['m','f']){
  const n=s.population.actors[id];n.place='park';n.mobility.position={node:'park'};
  n.week=Array.from({length:7},()=>Array(24).fill('social'));
 }
 const x=session({state:s});
 try{
  x.click('npc-social-toggle');x.click('hour');x.drain();
  assert.equal(x.state().timeline.minute,600);assert.equal(x.state().npcSocial.history.minutes,10);
  assert.equal(x.state().moneyCents,'45900');assert.equal(x.get('invitation').hidden,true);
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/Elena|Sara|conversando/);
  x.click('place-park');assert.doesNotMatch(x.get('nearby-npcs').textContent,/Elena|Sara|conversando/);
  x.click('tab-contacts');x.click('contact-m');
  assert.match(x.get('contact-info').textContent,/No sabes dónde está ahora/);
  assert.match(x.get('contact-info').textContent,/Aún no habéis conversado/);
  assert.doesNotMatch(x.get('contact-info').textContent,/Sara|10 min compartidos/);
 }finally{x.dispose();}
});

test('optional neighborhood adds two residents without prematurely listing their identities',()=>{
 const x=session({state:createMinuteGame({profile:'learning',walking:true,population:true})});
 try{
  x.click('tab-settings');
  assert.equal(x.get('neighborhood-enable').disabled,false);
  x.click('neighborhood-enable');
  assert.equal(x.state().timeline.minute,0);
  assert.equal(x.get('neighborhood-enable').hidden,true);
  assert.match(x.get('population-status').textContent,/4 personajes/);
  assert.doesNotMatch(x.get('contacts').textContent,/Iker|Nora/);
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/chaqueta azul|mochila verde|Iker|Nora/);
  assert.equal(Object.keys(x.state().relationships.edges).length,4);
  const saved=x.state();x.dispose();
  const y=session({data:x.data});
  try{
   assert.deepEqual(y.state(),saved);
   assert.doesNotMatch(y.get('contacts').textContent,/Iker|Nora/);
   y.click('tab-settings');y.click('reset');assert.equal(y.state().population,undefined);
   assert.equal(y.get('neighborhood-enable').disabled,true);
  }finally{y.dispose();}
 }finally{x.dispose();}
});
function neighborhoodUiState(){
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 const s=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200,week});
 const r=executeMinuteCommand(s,{type:'neighborhood.enable'});assert.ok(r.ok,r.code);
 for(const id of ['n1','n2']){
  const n=r.state.population.actors[id];n.place='park';n.mobility.position={node:'park'};n.week=structuredClone(week);
 }
 return r.state;
}
test('local unknown profile and active conversation conceal name until real contact completes, then reveal facts progressively',()=>{
 const x=session({state:neighborhoodUiState()});
 try{
  assert.match(x.get('nearby-npcs').textContent,/Persona con chaqueta azul/);
  assert.match(x.get('nearby-npcs').textContent,/Persona con mochila verde/);
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/Iker|Nora/);
  assert.doesNotMatch(x.get('contacts').textContent,/Iker|Nora/);
  x.click('nearby-n1');
  assert.match(x.get('contact-info').textContent,/Todavía no sabes su nombre/);
  assert.doesNotMatch(x.get('contact-info').textContent,/Iker|Dependiente|Senderismo|b01-3/);
  x.click('talk-start');
  assert.match(x.get('active').textContent,/Conversar con Persona con chaqueta azul/);
  x.click('plus1');x.drain();
  assert.doesNotMatch(x.get('contact-info').textContent,/Iker/);
  x.click('finish');x.drain();
  assert.equal(x.state().encounters.history.n1.minutes,5);
  assert.match(x.get('contact-info').textContent,/Iker/);
  assert.match(x.get('contact-info').textContent,/Ocupación aún desconocida/);
  assert.doesNotMatch(x.get('contact-info').textContent,/Dependiente|Senderismo/);
  x.get('talk-duration').value='10';x.get('talk-duration').onchange();x.click('talk-start');x.click('finish');x.drain();
  assert.match(x.get('contact-info').textContent,/Ocupación: Dependiente/);
  assert.doesNotMatch(x.get('contact-info').textContent,/Senderismo/);
  x.get('talk-duration').value='15';x.get('talk-duration').onchange();x.click('talk-start');x.click('finish');x.drain();
  assert.match(x.get('contact-info').textContent,/Interés: Senderismo/);
  assert.doesNotMatch(x.get('contact-info').textContent,/28 años|b01-3|Nora/);
  assert.match(x.get('contacts').textContent,/Iker/);
  assert.doesNotMatch(x.get('contacts').textContent,/Nora/);
 }finally{x.dispose();}
});
test('unidentified local details disappear on departure, while discovered contact remains after reload',()=>{
 const x=session({state:neighborhoodUiState()});
 try{
  x.click('nearby-n1');x.click('talk-start');x.click('finish');x.drain();
  x.click('contact-back');x.click('nearby-n2');
  assert.match(x.get('contact-info').textContent,/Persona con mochila verde/);
  x.click('tab-world');x.click('place-home');x.click('travel');x.click('finish');x.drain();
  assert.equal(x.state().place,'home');
  assert.equal(x.get('contact-detail').hidden,true);
  assert.equal(x.get('contact-info').textContent,'');
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/Iker|Nora|chaqueta azul|mochila verde/);
  assert.match(x.get('contacts').textContent,/Iker/);
  assert.doesNotMatch(x.get('contacts').textContent,/Nora/);
  x.dispose();
  const y=session({data:x.data});
  try{
   y.click('tab-contacts');y.click('contact-n1');
   assert.match(y.get('contact-info').textContent,/Iker.*No sabes dónde está ahora/);
   assert.equal(y.get('talk-start').disabled,true);
   assert.doesNotMatch(y.get('contact-info').textContent,/Nora|b01-3|Dependiente/);
  }finally{y.dispose();}
 }finally{x.dispose();}
});

test('multiple nearby NPC conversations are visible without revealing unidentified participants',()=>{
 const s=neighborhoodUiState();
 for(const id of ['m','f','n1','n2']){
  const n=s.population.actors[id];n.place='park';n.mobility.position={node:'park'};
  n.week=Array.from({length:7},()=>Array(24).fill('social'));n.activity=null;
 }
 const x=session({state:s});
 try{
  x.click('npc-social-toggle');x.click('plus5');x.drain();x.click('plus5');x.drain();x.click('plus5');x.drain();
  assert.equal(x.state().timeline.minute,1215);assert.equal(x.state().npcSocial.version,2);
  assert.equal(Object.keys(x.state().npcSocial.active).length,2);
  assert.equal((x.get('nearby-npcs').textContent.match(/están conversando/g)??[]).length,2);
  assert.match(x.get('nearby-npcs').textContent,/Persona con chaqueta azul/);
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/Iker|Nora/);
  assert.doesNotMatch(x.get('contacts').textContent,/Iker|Nora/);
  assert.equal(x.get('invitation').hidden,true);
  x.click('nearby-n1');assert.equal(x.get('talk-start').disabled,true);
  const saved=x.state();x.dispose();
  const y=session({data:x.data});
  try{
   assert.deepEqual(y.state(),saved);
   assert.equal((y.get('nearby-npcs').textContent.match(/están conversando/g)??[]).length,2);
   y.click('plus5');y.drain();y.click('plus5');y.drain();
   assert.equal(Object.keys(y.state().npcSocial.history).length,2);
   assert.doesNotMatch(y.get('nearby-npcs').textContent,/están conversando|Iker|Nora/);
   assert.doesNotMatch(y.get('contacts').textContent,/Iker|Nora/);
  }finally{y.dispose();}
 }finally{x.dispose();}
});
test('remote simultaneous meetings never expose names, private scores or meeting history',()=>{
 const s=neighborhoodUiState();s.place='work';s.mobility.position={node:'work'};
 s.week=Array.from({length:7},()=>Array(24).fill('work'));
 for(const id of ['m','f','n1','n2']){
  const n=s.population.actors[id];n.place='park';n.mobility.position={node:'park'};
  n.week=Array.from({length:7},()=>Array(24).fill('social'));n.activity=null;
 }
 const x=session({state:s});
 try{
  x.click('npc-social-toggle');x.click('hour');x.drain();
  assert.equal(x.state().timeline.minute,1260);assert.equal(x.state().moneyCents,'45900');
  assert.equal(Object.keys(x.state().npcSocial.history).length,2);
  assert.equal(x.get('invitation').hidden,true);
  x.click('place-park');
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/Elena|Sara|Iker|Nora|chaqueta azul|mochila verde|conversando/);
  assert.doesNotMatch(x.get('contacts').textContent,/Iker|Nora/);
  x.click('tab-contacts');x.click('contact-m');
  assert.match(x.get('contact-info').textContent,/No sabes dónde está ahora/);
  assert.match(x.get('contact-info').textContent,/Aún no habéis conversado/);
 }finally{x.dispose();}
});


test('Auto can jump through the entire scheduled overnight sleep with shared NPC clock',()=>{
 const start=createMinuteGame({profile:'basic',food:true,walking:true,population:true,minute:23*60+30});
 const x=session({state:start});
 try{
  x.click('auto');x.step();
  assert.equal(x.state().timeline.activity.id,'sleep');
  assert.equal(x.get('finish').disabled,false);
  assert.equal(x.get('finish').textContent,'Hasta despertar');
  const stale=[...x.queue.values()][0].fn;
  const before=x.state();
  x.click('finish');
  assert.equal(x.queue.size,1);
  assert.equal([...x.queue.values()][0].delay,0);
  assert.equal(x.app.getTarget(),31*60);
  stale();assert.deepEqual(x.state(),before);assert.equal(x.queue.size,1);
  assert.equal(x.get('finish').disabled,true);
  x.drain();
  assert.equal(x.state().timeline.minute,31*60);
  assert.equal(x.state().timeline.activity,null);
  assert.equal(x.app.isRunning(),false);
  assert.equal(x.app.getTarget(),null);
  const expected=executeMinuteCommand(before,{type:'routine.advance',minutes:31*60-before.timeline.minute});
  assert.ok(expected.ok);assert.deepEqual(x.state(),expected.state);
 }finally{x.dispose();}
});
test('Auto finish respects explicit manual sleep and ordinary activity boundaries',()=>{
 for(const id of ['sleep','rest']){
  const start=createMinuteGame({profile:'basic'});
  const x=session({state:start});
  try{
   x.get('action').value=id;x.get('action').onchange();x.click('start');
   const end=x.state().timeline.activity.end;
   x.click('auto');x.step();
   assert.equal(x.get('finish').disabled,false);
   const before=x.state();
   x.click('finish');x.drain();
   assert.equal(x.state().timeline.minute,end);
   assert.equal(x.state().timeline.activity,null);
   assert.equal(x.app.isRunning(),false);
   const expected=executeMinuteCommand(before,{type:'routine.advance',minutes:end-before.timeline.minute});
   assert.ok(expected.ok);assert.deepEqual(x.state(),expected.state);
  }finally{x.dispose();}
 }
});
test('Auto finish stops at learning decisions and does not permit a second jump while blocked',()=>{
 const start=createMinuteGame({place:'school',week:Array.from({length:7},()=>Array(24).fill('study'))});
 start.skills.coding=4.99;start.memory.coding=4.99;
 const x=session({state:start});
 try{
  x.get('action').value='study';x.get('action').onchange();x.click('start');
  assert.equal(x.state().timeline.activity.id,'study');
  x.click('auto');
  assert.equal(x.state().event,null);
  assert.equal(x.get('finish').disabled,false);
  x.click('finish');x.drain();
  assert.equal(x.state().event,'project');
  assert.equal(x.app.getTarget(),60);
  assert.equal(x.get('finish').disabled,true);
  assert.equal(x.app.isRunning(),false);
  const before=x.state();x.get('finish').onclick();assert.deepEqual(x.state(),before);
  x.click('reject');x.click('resume');x.drain();
  assert.equal(x.state().timeline.minute,60);
 }finally{x.dispose();}
});
test('finish remains bounded for an all-sleep weekly template',()=>{
 const start=createMinuteGame({profile:'basic',week:Array.from({length:7},()=>Array(24).fill('sleep'))});
 const x=session({state:start});
 try{
  assert.equal(x.get('finish').disabled,true);
  x.click('auto');x.step();x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,60);
  assert.equal(x.app.isRunning(),false);
 }finally{x.dispose();}
});


test('generated neighborhood is opt-in, persists ten NPCs and does not reveal their names on activation',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,population:true,minute:617});
 const x=session({state:s});
 try{
  x.click('tab-settings');
  assert.equal(x.get('generated-enable').disabled,true);
  x.click('neighborhood-enable');
  assert.equal(x.get('generated-enable').disabled,false);
  const old=x.state();x.click('generated-enable');
  const next=x.state();
  assert.equal(next.timeline.minute,617);assert.equal(next.population.version,2);
  assert.equal(Object.keys(next.population.actors).length,10);assert.equal(next.population.generatedSince,617);
  assert.equal(next.moneyCents,old.moneyCents);assert.deepEqual(next.relationships,old.relationships);
  assert.equal(x.get('generated-enable').hidden,true);
  assert.match(x.get('population-status').textContent,/10 personajes/);
  assert.equal(x.get('contact-g1-1'),undefined);
  assert.equal(x.get('nearby-g1-1'),undefined);
  const y=session({data:x.data});
  try{assert.deepEqual(y.state(),next);assert.equal(y.get('generated-enable').hidden,true);}
  finally{y.dispose();}
 }finally{x.dispose();}
});


test('expanded granular district exposes two physical destinations without revealing private residents',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,population:true})});
 try{
  x.click('place-home2');
  assert.equal(x.get('destination').value,'home2');
  assert.match(x.get('selected-name').textContent,/bloque 02/i);
  assert.match(x.get('selected-facts').textContent,/20 viviendas/);
  assert.match(x.get('travel-quote').textContent,/1120 m · 14 min a pie/);
  x.click('travel');x.click('finish');x.drain();
  assert.equal(x.state().place,'home2');assert.equal(x.state().timeline.minute,14);
  assert.equal(x.get('place-home2').getAttribute('aria-current'),'location');
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/Elena|Sara/);
  x.click('place-work2');
  assert.match(x.get('selected-facts').textContent,/10/);
  assert.match(x.get('travel-quote').textContent,/800 m · 10 min a pie/);
 }finally{x.dispose();}
});


test('district expansion is opt-in and persists 25 autonomous NPCs without identifying strangers',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,population:true,minute:617});
 const x=session({state:s});
 try{
  x.click('tab-settings');
  assert.equal(x.get('district-enable').disabled,true);
  x.click('neighborhood-enable');
  x.click('generated-enable');
  assert.equal(x.get('district-enable').disabled,false);
  const old=x.state();x.click('district-enable');
  const next=x.state();
  assert.equal(next.timeline.minute,617);assert.equal(next.population.version,3);
  assert.equal(Object.keys(next.population.actors).length,25);
  assert.equal(next.population.districtSince,617);
  assert.deepEqual(next.relationships,old.relationships);assert.equal(next.moneyCents,old.moneyCents);
  assert.equal(x.get('district-enable').hidden,true);
  assert.match(x.get('population-status').textContent,/25 personajes/);
  assert.equal(x.get('contact-g2-7'),undefined);
  assert.equal(x.get('nearby-g2-7'),undefined);
  const y=session({data:x.data});
  try{assert.deepEqual(y.state(),next);assert.equal(y.get('district-enable').hidden,true);}
  finally{y.dispose();}
 }finally{x.dispose();}
});


test('student employment pilot is explicit, persistent and does not change player money or reveal new contacts',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,population:true,minute:617});
 const x=session({state:s});
 try{
  x.click('tab-settings');
  assert.equal(x.get('student-employment-enable').disabled,true);
  x.click('neighborhood-enable');x.click('generated-enable');x.click('district-enable');
  assert.equal(x.get('student-employment-enable').disabled,false);
  const old=x.state();x.click('student-employment-enable');
  const next=x.state();
  assert.equal(next.timeline.minute,617);assert.equal(next.population.studentEmploymentSince,617);
  assert.equal(next.moneyCents,old.moneyCents);assert.deepEqual(next.relationships,old.relationships);
  assert.equal(x.get('student-employment-enable').hidden,true);
  assert.equal(x.get('contact-g2-6'),undefined);
  assert.match(x.get('student-employment-status').textContent,/20 h/);
  const y=session({data:x.data});
  try{assert.deepEqual(y.state(),next);assert.equal(y.get('student-employment-enable').hidden,true);}
  finally{y.dispose();}
 }finally{x.dispose();}
});


test('expanded granular map exposes third block, two workplaces and second study site',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,population:true})});
 try{
  x.click('place-home3');
  assert.equal(x.get('destination').value,'home3');assert.match(x.get('selected-name').textContent,/bloque 03/i);
  assert.match(x.get('selected-facts').textContent,/20 viviendas/);
  assert.match(x.get('travel-quote').textContent,/1200 m · 15 min a pie/);
  x.click('travel');x.click('finish');x.drain();
  assert.equal(x.state().place,'home3');assert.equal(x.state().timeline.minute,15);
  assert.equal(x.get('place-home3').getAttribute('aria-current'),'location');
  assert.doesNotMatch(x.get('nearby-npcs').textContent,/Elena|Sara/);
  for(const id of ['work3','work4','school2']){
   x.click('place-'+id);assert.equal(x.get('destination').value,id);
   assert.match(x.get('selected-facts').textContent,id==='school2'?/16/:/10/);
  }
  assert.match(x.get('travel-quote').textContent,/1200 m · 15 min a pie/);
 }finally{x.dispose();}
});


test('50-NPC expansion requires employment and persists without disclosing undiscovered inhabitants',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,population:true,minute:617});
 const x=session({state:s});
 try{
  x.click('tab-settings');
  assert.equal(x.get('city-enable').disabled,true);
  x.click('neighborhood-enable');x.click('generated-enable');x.click('district-enable');
  assert.equal(x.get('city-enable').disabled,true);
  x.click('student-employment-enable');
  assert.equal(x.get('city-enable').disabled,false);
  const old=x.state();x.click('city-enable');
  const next=x.state();
  assert.equal(next.timeline.minute,617);assert.equal(next.population.citySince,617);
  assert.equal(next.population.version,4);assert.equal(Object.keys(next.population.actors).length,50);
  assert.equal(next.moneyCents,old.moneyCents);assert.deepEqual(next.relationships,old.relationships);
  for(const [id,a] of Object.entries(old.population.actors))assert.deepEqual(next.population.actors[id],a);
  assert.equal(x.get('city-enable').hidden,true);
  assert.match(x.get('population-status').textContent,/50 personajes/);
  assert.equal(x.get('contact-g3-12'),undefined);assert.equal(x.get('nearby-g3-12'),undefined);
  const y=session({data:x.data});
  try{assert.deepEqual(y.state(),next);assert.equal(y.get('city-enable').hidden,true);}
  finally{y.dispose();}
 }finally{x.dispose();}
});


test('expanded district offers compact map labels, full accessible names and usable alternate leisure venues',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,population:true})});
 try{
  x.click('place-home4');
  assert.equal(x.get('destination').value,'home4');assert.match(x.get('selected-name').textContent,/Bloque 04/);
  assert.match(x.get('selected-facts').textContent,/20 viviendas/);
  assert.match(x.get('travel-quote').textContent,/1600 m · 20 min a pie/);
  assert.match(x.get('place-home4').textContent,/B04/);
  assert.match(x.get('place-home4').getAttribute('aria-label'),/Bloque 04/);
  x.click('map-plus');x.click('map-plus');
  assert.match(x.get('place-home4').textContent,/Bloque 04/);
  for(const id of ['work5','work6','work7','work8','school3','school4','home5','home6']){
   x.click('place-'+id);assert.equal(x.get('destination').value,id);
   assert.match(x.get('selected-facts').textContent,id.startsWith('work')?/10/:id.startsWith('school')?/16/:/20 viviendas/);
  }
  for(const [place,action,capacity] of [['park2','social',40],['gym2','train',30]]){
   x.get('destination').value=place;x.get('destination').onchange();
   assert.match(x.get('selected-facts').textContent,new RegExp(String(capacity)));
   x.click('travel');x.click('finish');x.drain();assert.equal(x.state().place,place);
   x.get('action').value=action;x.get('action').onchange();
   assert.equal(x.get('start').disabled,false);
   x.click('start');assert.equal(x.state().timeline.activity.id,action);
   x.click('finish');x.drain();
   assert.equal(x.state().timeline.activity,null);assert.equal(x.state().place,place);
  }
  assert.equal(Object.keys(x.state().population.actors).length,2);
  assert.deepEqual(loadMinuteGame(x.data.get(minuteSaveKey)),x.state());
 }finally{x.dispose();}
});


test('100-NPC settings expansion is gated by 50 NPC and preserves the previous save',()=>{
 const x=session({state:createMinuteGame({profile:'basic',walking:true,population:true,minute:617})});
 try{
  x.click('tab-settings');
  assert.equal(x.get('urban-enable').disabled,true);
  x.click('neighborhood-enable');x.click('generated-enable');x.click('district-enable');
  x.click('student-employment-enable');
  assert.equal(x.get('urban-enable').disabled,true);
  x.click('city-enable');assert.equal(x.get('urban-enable').disabled,false);
  const old=x.state();x.click('urban-enable');const next=x.state();
  assert.equal(next.timeline.minute,617);assert.equal(next.population.urbanSince,617);
  assert.equal(next.population.version,5);assert.equal(Object.keys(next.population.actors).length,100);
  assert.equal(next.moneyCents,old.moneyCents);assert.deepEqual(next.relationships,old.relationships);
  for(const [id,a] of Object.entries(old.population.actors))assert.deepEqual(next.population.actors[id],a);
  assert.equal(x.get('urban-enable').hidden,true);
  assert.match(x.get('population-status').textContent,/100 personajes/);
  assert.match(x.get('urban-status').textContent,/seis bloques/);
  assert.equal(x.get('contact-g4-50'),undefined);assert.equal(x.get('nearby-g4-50'),undefined);
  const y=session({data:x.data});
  try{assert.deepEqual(y.state(),next);assert.equal(y.get('urban-enable').hidden,true);}
  finally{y.dispose();}
 }finally{x.dispose();}
});

test('bank guidance from home estimates the real walking route but not shared stock',()=>{
 for(const [minute,pattern] of [[450,/Llegada estimada a las 07:41.*esperar hasta las 08:00/],
  [470,/Llegada estimada a las 08:01/],[1180,/no hay tiempo para terminar la recogida antes del cierre/]]){
  const state=createMinuteGame({profile:'basic',food:true,walking:true,place:'home',minute});
  state.moneyCents='0';
  const x=session({state});
  try{
   x.click('aid-enable');
   const shown=x.get('aid-status').textContent;
   assert.match(shown,pattern);
   assert.match(shown,/pueden agotarse; no se reservan/);
   assert.doesNotMatch(shown,/Existencias presentes/);
   assert(x.get('aid-collect').disabled);
   assert.equal(x.state().timeline.minute,minute);
   assert.equal(x.state().timeline.activity,null);
   assert.equal(x.state().foodBank.totalVisits,0);
  }finally{x.dispose();}
 }
});

test('arriving at the bank respects all four live clock boundaries without advancing time',()=>{
 const cliffs=[
  {minute:479,enabled:false,notice:/abre a las 08:00/},
  {minute:480,enabled:true,notice:null},
  {minute:1180,enabled:true,notice:null},
  {minute:1181,enabled:false,notice:/no da tiempo a terminar/},
 ];
 for(const {minute,enabled,notice} of cliffs){
  const state=createMinuteGame({profile:'basic',food:true,walking:true,place:'food-bank',minute});
  state.moneyCents='0';
  const x=session({state});
  try{
   x.click('aid-enable');
   assert.equal(x.get('aid-collect').disabled,!enabled,String(minute));
   if(notice)assert.match(x.get('aid-status').textContent,notice);
   assert.equal(x.state().timeline.minute,minute);
   assert.equal(x.state().foodBank.totalVisits,0);
   if(enabled){
    x.click('aid-collect');
    assert.equal(x.state().timeline.activity.end,minute+20);
   }
  }finally{x.dispose();}
 }
});

test('after a real bank visit, the panel explains cooldown without advancing or promising stock',()=>{
 let state=createMinuteGame({profile:'basic',food:true,walking:true,place:'food-bank',minute:480});
 state.moneyCents='0';
 for(const command of [{type:'foodBank.enable'},{type:'foodBank.collect'},{type:'advance',minutes:20}]){
  const result=executeMinuteCommand(state,command);
  assert(result.ok,result.code);state=result.state;
 }
 assert.equal(state.foodBank.lastVisitByActor.p,500);
 const x=session({state});
 try{
  assert(x.get('aid-collect').disabled);
  assert.match(x.get('aid-status').textContent,/faltan 48 h 0 min.*comprueba horario y disponibilidad/);
  assert.equal(x.state().timeline.minute,500);
  assert.equal(x.state().foodBank.totalVisits,1);
 }finally{x.dispose();}
});

test('Economy renders only the current player payroll when the save already opted in',()=>{
 const legacy=createMinuteGame({profile:'basic',food:true,walking:true,place:'work',minute:480});
 const execute=(state,command)=>{const r=executeMinuteCommand(state,command);assert(r.ok,r.code);return r.state;};
 let monthly=execute(legacy,{type:'payroll.monthly.enable'});
 monthly=execute(monthly,{type:'activity.start',id:'work',duration:30});
 monthly=execute(monthly,{type:'advance',minutes:15});
 assert(BigInt(monthly.monthlyPayroll.pendingCents)>0n);
 assert.equal(monthly.moneyCents,legacy.moneyCents);
 for(const [state,hasMonthly] of [[legacy,false],[monthly,true]]){
  const before=structuredClone(state),x=session({state});
  try {
   x.click('tab-economy');
   const shown=x.get('economy-info').textContent;
   if(hasMonthly){
    assert.match(shown,/Salario devengado \(no disponible\): [1-9]/);
    assert.match(shown,/Próximo corte y cobro: 01\/02\/2030 · 00:00/);
    assert.match(shown,/Última nómina: Todavía no cobrada/);
   }else assert.doesNotMatch(shown,/Salario devengado|Próximo corte y cobro|Última nómina/);
   assert.deepEqual(x.state(),before);
  }finally{x.dispose();}
 }
});

function nearbyUnknownFixture(leaves=false){
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 const start=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200,week});
 const expanded=executeMinuteCommand(start,{type:'neighborhood.enable'});
 assert.equal(expanded.ok,true);
 const state=expanded.state,n=state.population.actors.n1;
 n.place='park';n.mobility.position={node:'park'};
 n.week=leaves?Array.from({length:7},()=>Array(24).fill('work')):week;
 n.activity=null;
 return state;
}
test('returning from a nearby person restores the map and original focus without progressing time',()=>{
 const x=session({state:nearbyUnknownFixture()});
 try{
  const before=x.data.get(minuteSaveKey);
  x.click('nearby-n1');
  assert.match(x.get('contact-info').textContent,/Todavía no sabes su nombre/);
  assert.match(x.get('contact-back').textContent,/Volver al mapa/);
  assert.equal(x.focus(),x.get('contact-back'));
  x.click('contact-back');
  assert.equal(x.get('view-world').hidden,false);
  assert.equal(x.focus(),x.get('nearby-n1'));
  x.click('tab-contacts');x.click('contact-m');
  assert.match(x.get('contact-back').textContent,/Volver a contactos/);
  x.click('contact-back');
  assert.equal(x.get('view-contacts').hidden,false);
  assert.equal(x.focus(),x.get('contact-m'));
  assert.equal(x.data.get(minuteSaveKey),before);
 }finally{x.dispose();}
});
test('a departing stranger closes their temporary detail and restores focus to the world tab',()=>{
 const x=session({state:nearbyUnknownFixture(true)});
 try{
  x.click('nearby-n1');assert.equal(x.focus(),x.get('contact-back'));
  x.click('plus1');x.drain();
  assert.equal(x.state().timeline.minute,1201);
  assert.equal(x.get('nearby-n1'),undefined);
  assert.equal(x.get('contact-detail').hidden,true);
  assert.equal(x.get('view-world').hidden,false);
  assert.equal(x.focus(),x.get('tab-world'));
 }finally{x.dispose();}
});

test('urgent needs stay in the HUD across tabs and leave after actual self-care',()=>{
 const state=createMinuteGame({profile:'basic',walking:true});
 state.needs.hydration=108000;
 const x=session({state});
 try{
  const before=x.data.get(minuteSaveKey);
  for(const tab of ['profile','economy','world']){
   x.click('tab-'+tab);
   assert.equal(x.get('urgent-needs').textContent,'Hidratación baja');
  }
  assert.equal(x.data.get(minuteSaveKey),before);
  x.get('action').value='water';x.get('action').onchange();x.click('start');x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,1);
  assert.equal(x.get('urgent-needs').textContent,'');
  assert.match(html,/id="m-urgent-needs"[^>]+role="status"/);
 }finally{x.dispose();}
});

test('activity and remaining time stay in the shared HUD when switching between view tabs',()=>{
 const header=html.split('<nav class="game-tabs"')[0];
 for(const id of ['active','progress','remaining'])assert.ok(header.includes('id="m-'+id+'"'));
 const x=session({state:createMinuteGame({profile:'basic',walking:false})});
 try{
  x.get('destination').value='gym';x.get('destination').onchange();x.click('travel');
  const before=x.data.get(minuteSaveKey);x.click('tab-economy');
  assert.match(x.get('active').textContent,/Desplazamiento → Dojo/);
  assert.match(x.get('remaining').textContent,/30 min restantes/);
  assert.equal(x.data.get(minuteSaveKey),before);
  x.click('plus5');x.drain();
  assert.match(x.get('remaining').textContent,/25 min restantes/);
  assert.equal(x.get('progress').value,5);
  x.click('finish');x.drain();
  assert.equal(x.state().timeline.minute,30);assert.equal(x.state().place,'gym');
  assert.equal(x.get('view-economy').hidden,false);
  assert.match(x.get('active').textContent,/Sin actividad en curso/);
 }finally{x.dispose();}
});

test('a granular tab whose local save was superseded cannot overwrite newer progress',()=>{
 const data=new Map([[minuteSaveKey,JSON.stringify(createMinuteGame({profile:'basic'}))]]);
 const winner=session({data}),stale=session({data});
 try{
  winner.click('plus5');winner.drain();
  const confirmed=data.get(minuteSaveKey);
  stale.click('plus1');stale.drain();
  assert.equal(stale.state().timeline.minute,0);
  assert.equal(data.get(minuteSaveKey),confirmed);
  assert.match(stale.get('storage-warning').textContent,/Otra pestaña.*Recarga/);
  assert.equal(stale.get('plus1').disabled,true);
  assert.equal(stale.get('reset').disabled,true);
  stale.click('reset');assert.equal(data.get(minuteSaveKey),confirmed);
  const reopened=session({data});
  try{reopened.click('plus1');reopened.drain();assert.equal(reopened.state().timeline.minute,6);}
  finally{reopened.dispose();}
 }finally{winner.dispose();stale.dispose();}
});
test('a queued advance stops before executing if another page committed since it was queued',()=>{
 const data=new Map([[minuteSaveKey,JSON.stringify(createMinuteGame({profile:'basic'}))]]);
 const winner=session({data}),stale=session({data});
 try{
  stale.click('hour');
  assert.equal(stale.queue.size,1);
  winner.click('plus5');winner.drain();
  const confirmed=data.get(minuteSaveKey);
  stale.step();
  assert.equal(stale.queue.size,0);
  assert.equal(stale.app.isRunning(),false);
  assert.equal(stale.state().timeline.minute,0);
  assert.equal(data.get(minuteSaveKey),confirmed);
 }finally{winner.dispose();stale.dispose();}
});

test('opening the agenda from the map moves focus to the selected routine tab without changing the save',()=>{
 const x=session({state:createMinuteGame({profile:'basic'})});
 try{
  const before=x.data.get(minuteSaveKey);
  const state=x.state();
  x.get('view-agenda').focus();
  x.click('view-agenda');
  assert.equal(x.get('view-world').hidden,true);
  assert.equal(x.get('view-routine').hidden,false);
  assert.equal(x.get('tab-routine').getAttribute('aria-current'),'page');
  assert.equal(x.focus(),x.get('tab-routine'));
  assert.deepEqual(x.state(),state);
  assert.equal(x.data.get(minuteSaveKey),before);
 }finally{x.dispose();}
});

test('automatic redraw keeps keyboard focus on the same nearby NPC while still visible',()=>{
 const x=session({state:nearbyUnknownFixture()});
 try {
  x.get('speed').value='1';x.click('auto');
  const contact=x.get('nearby-n1');
  contact.focus();x.step();
  assert.equal(x.state().timeline.minute,1201);
  assert.equal(x.focus(),x.get('nearby-n1'));
  assert.equal(x.get('nearby-n1'),contact);
 } finally{x.dispose();}
});
test('automatic redraw moves keyboard focus to the world tab if the focused NPC leaves',()=>{
 const x=session({state:nearbyUnknownFixture(true)});
 try {
  x.get('speed').value='1';x.click('auto');
  const contact=x.get('nearby-n1');
  contact.focus();x.step();
  assert.equal(x.state().timeline.minute,1201);
  assert.equal(x.get('nearby-n1'),undefined);
  assert.equal(x.focus(),x.get('tab-world'));
 } finally{x.dispose();}
});

test('cancel initial simultaneous water returns accurate status without hydration, time or wage',()=>{
 const state=createMinuteGame({profile:'basic',walking:true,place:'work'});
 state.needs.hydration=20*6000;
 const x=session({state});
 try{
  x.get('action').value='work';x.get('action').onchange();x.click('start');x.click('secondary-water');
  const before=x.state();x.get('action').focus();x.click('secondary-cancel');
  const after=x.state();assert.equal(after.timeline.minute,before.timeline.minute);
  assert.equal(after.moneyCents,before.moneyCents);assert.deepEqual(after.needs,before.needs);
  assert.equal(after.timeline.activity.end,before.timeline.activity.end);
  assert.equal(after.timeline.activity.secondary,undefined);
  assert.match(x.get('status').textContent,/Acción secundaria cancelada.*actividad principal continúa/);
  assert.equal(x.focus(),x.get('action'));
 }finally{x.dispose();}
});

test('contact search persists after viewing and returning to a filtered contact',()=>{
 const x=session();
 const before=x.state(), raw=x.data.get(minuteSaveKey);
 x.click('tab-contacts');
 const search=x.get('contact-search');
 assert.ok(search,'labeled contact search is present');
 search.value='  ÉLÉNA  ';search.oninput();
 assert.equal(x.get('contact-f').hidden,true);
 assert.equal(x.get('contact-m').hidden,false);
 x.click('contact-m');
 assert.equal(x.get('contact-filter').hidden,true);
 x.click('contact-back');
 assert.equal(search.value,'  ÉLÉNA  ');
 assert.equal(x.focus(),x.get('contact-m'));
 assert.equal(x.get('contact-f').hidden,true);
 assert.deepEqual(x.state(),before);
 assert.equal(x.data.get(minuteSaveKey),raw);
});
test('contact search does not show unknown names, occupations or simulation data',()=>{
 const x=session();
 x.click('tab-contacts');
 const search=x.get('contact-search');
 assert.ok(search);
 search.value='an unknown name';search.oninput();
 assert.equal(x.get('contact-no-matches').hidden,false);
 search.value='electricista';search.oninput();
 assert.equal(x.get('contact-f').hidden,true);
 assert.equal(x.get('contact-m').hidden,true);
 assert.equal(x.get('contact-no-matches').hidden,false);
 search.value='';search.oninput();
 assert.equal(x.get('contact-no-matches').hidden,true);
 assert.equal(x.get('contact-f').hidden,false);
 assert.equal(x.get('contact-m').hidden,false);
});

test('returning from a contact restores the long list page position including zero',()=>{
 for(const position of [0,734]){
  const page={scrollTop:position},x=session();x.setScrollingElement(page);
  try{
   const before=x.state(), raw=x.data.get(minuteSaveKey);
   x.click('tab-contacts');x.click('contact-m');
   page.scrollTop=111; // Detail changes document height.
   x.click('contact-back');
   assert.equal(page.scrollTop,position);
   assert.equal(x.focus(),x.get('contact-m'));
   assert.deepEqual(x.state(),before);
   assert.equal(x.data.get(minuteSaveKey),raw);
  }finally{x.dispose();}
 }
});
test('leaving Contacts for another tab discards its pending scroll restoration',()=>{
 const page={scrollTop:735},x=session();x.setScrollingElement(page);
 try{
  x.click('tab-contacts');x.click('contact-m');page.scrollTop=114;
  x.click('tab-profile');x.click('tab-contacts');page.scrollTop=143;
  x.click('contact-back');
  assert.equal(page.scrollTop,143);
  assert.equal(x.focus(),x.get('contact-m'));
 }finally{x.dispose();}
});

test('food configuration describes and clears the cooking lock without changing stored ingredients',()=>{
 const init=createMinuteGame({profile:'basic',week:Array.from({length:7},()=>Array(24).fill('rest')),food:true});
 const started=executeMinuteCommand(init,{type:'routine.advance',minutes:120});
 assert.equal(started.state.timeline.activity.id,'domestic.cook');
 const x=session({state:started.state});
 try{
  x.click('tab-economy');
  const note=x.get('food-config-note'),before=x.data.get(minuteSaveKey);
  assert.match(note.textContent,/cocina/);
  assert.equal(note.hidden,false);
  for(const id of ['food-mode','food-target','food-budget','food-save']){
   assert.equal(x.get(id).disabled,true);
   assert.equal(x.get(id).getAttribute('aria-describedby'),note.id);
  }
  x.click('tab-journal');x.click('tab-economy');assert.equal(x.data.get(minuteSaveKey),before);
  x.click('finish');x.drain();
  assert.equal(note.hidden,true);assert.equal(note.textContent,'');
  assert.equal(x.get('food-save').disabled,false);
  assert.equal(x.state().food.cooked,14);assert.equal(x.state().moneyCents,'41920');
 }finally{x.dispose();}
});
test('a pending decision has priority over the general food configuration lock',()=>{
 const init=createMinuteGame({food:true,place:'school',week:Array.from({length:7},()=>Array(24).fill('study'))});
 init.skills.coding=4.99;init.memory.coding=4.99;
 const x=session({state:init});
 try{
  x.get('action').value='study';x.get('action').onchange();x.click('start');x.click('finish');x.drain();
  assert.equal(x.state().event,'project');x.click('tab-economy');
  assert.match(x.get('food-config-note').textContent,/decisión pendiente/);
  x.click('reject');assert.match(x.get('food-config-note').textContent,/actividad/);
  assert.equal(x.get('food-save').disabled,true);
 }finally{x.dispose();}
});

function savedRoutineApplicationFixture(){
 const state=createMinuteGame({profile:'basic',walking:true,minute:1430});
 const template={version:1,id:'saved-application',name:'Nueva semana',week:state.week.map(day=>[...day])};
 template.week[1][10]='rest';template.week[2][8]='study';
 const key=minuteTemplatePrefix+template.id;
 const data=new Map([[key,JSON.stringify(template)],['routinebound-v1','legacy']]);
 return {state,template,key,data};
}
function openSavedRoutineApplication(x){
 const row=x.get('template-list').children[0];
 const button=row.children.find(n=>n.textContent==='Aplicar ahora');assert(button);
 button.onclick();
 return {row,confirm:row.children.find(n=>n.textContent==='Confirmar aplicación'),cancel:row.children.find(n=>n.textContent==='Cancelar')};
}
test('saved routine confirmation is durable and never modifies a stored copy or advances the world',()=>{
 const {state,template,key,data}=savedRoutineApplicationFixture(),x=session({state,data});
 try{
  x.get('template-name').value='Borrador';
  const before=[...data],cancelled=openSavedRoutineApplication(x);
  assert(cancelled.confirm);assert.equal(x.focus(),cancelled.cancel);
  assert.match(cancelled.row.children[0].textContent,/2 de 168 bloques/);
  cancelled.cancel.onclick();assert.deepEqual([...data],before);
  const confirmed=openSavedRoutineApplication(x);confirmed.confirm.onclick();
  assert.deepEqual(x.state(),{...state,week:template.week});
  assert.deepEqual(loadMinuteGame(data.get(minuteSaveKey)),x.state());
  assert.equal(data.get(key),JSON.stringify(template));assert.equal(data.get('routinebound-v1'),'legacy');
  assert.equal(x.get('template-name').value,'Borrador');
  assert.match(x.get('template-status').textContent,/Rutina aplicada/);
  const next= openSavedRoutineApplication(x);assert.equal(next.confirm,undefined);
  assert.match(x.get('template-status').textContent,/ya coincide/);
 }finally{x.dispose();}
});
test('failed save keeps the prior active week and confirmation can retry',()=>{
 const {state,template,data}=savedRoutineApplicationFixture();let failing=false;
 const x=session({state,data,failWrite:()=>failing});
 try{
  const before=[...data],p=openSavedRoutineApplication(x);failing=true;p.confirm.onclick();
  assert.deepEqual(x.state(),state);assert.deepEqual([...data],before);
  assert.match(x.get('template-status').textContent,/No se pudo guardar/);assert.equal(x.focus(),p.cancel);
  failing=false;p.confirm.onclick();assert.deepEqual(x.state().week,template.week);
  assert.deepEqual(loadMinuteGame(data.get(minuteSaveKey)),x.state());
 }finally{x.dispose();}
});
test('a changed template or an edited active calendar invalidates confirmation without overwriting',()=>{
 for(const staleTemplate of [true,false]){
  const {state,template,key,data}=savedRoutineApplicationFixture(),x=session({state,data});
  try{
   const p=openSavedRoutineApplication(x);
   if(staleTemplate)data.set(key,JSON.stringify({...template,name:'Otra pestaña'}));
   else{x.get('edit-day').value='3';x.get('edit-hour').value='12';x.get('edit-action').value='rest';x.click('edit');}
   const before=[...data],current=x.state();p.confirm.onclick();
   assert.deepEqual([...data],before);assert.deepEqual(x.state(),current);
   assert.match(x.get('template-status').textContent,/ha cambiado|cambió desde/);
  }finally{x.dispose();}
 }
});
test('applying a template does not cancel a running activity or a paused advance',()=>{
 const {state,data}=savedRoutineApplicationFixture(),x=session({state,data});
 try{
  x.click('start');const before=x.state(),bytes=[...data];
  const blocked=openSavedRoutineApplication(x);assert.equal(blocked.confirm,undefined);
  assert.match(x.get('template-status').textContent,/Termina la actividad/);assert.deepEqual(x.state(),before);assert.deepEqual([...data],bytes);
  x.click('cancel');x.click('hour');x.click('pause');
  const paused=x.state(),target=x.app.getTarget();
  assert.notEqual(target,null);assert.equal(openSavedRoutineApplication(x).confirm,undefined);
  assert.match(x.get('template-status').textContent,/avance pendiente/);assert.deepEqual(x.state(),paused);assert.equal(x.app.getTarget(),target);
 }finally{x.dispose();}
});

function scheduledRoutineUiFixture({minute=8635,weekId='rest',nextId='water',place='home'}={}){
 const week=Array.from({length:7},()=>Array(24).fill(weekId));
 const state=createMinuteGame({profile:'basic',walking:true,minute,week,place});
 const template={version:1,id:'saved-schedule',name:'Semana nueva',week:Array.from({length:7},()=>Array(24).fill(nextId))};
 const key=minuteTemplatePrefix+template.id;
 return {state,template,key,data:new Map([[key,JSON.stringify(template)],['routinebound-v1','legacy']])};
}
function openSavedRoutineSchedule(x){
 const row=x.get('template-list').children[0];
 const button=row.children.find(n=>n.textContent==='Programar próximo lunes');assert(button);
 button.onclick();
 return {row,confirm:row.children.find(n=>n.textContent==='Confirmar programación'),cancel:row.children.find(n=>n.textContent==='Cancelar')};
}
test('scheduling displays the exact simulated Monday and restores after reload',()=>{
 const {state,template,key,data}=scheduledRoutineUiFixture();let x=session({state,data});
 try{
  x.get('template-name').value='Borrador';
  const before=[...data],cancelled=openSavedRoutineSchedule(x);
  assert(cancelled.confirm);assert.equal(x.focus(),cancelled.cancel);
  assert.match(cancelled.row.children[0].textContent,/lunes 2030-01-07 a las 00:00/);
  cancelled.cancel.onclick();assert.deepEqual([...data],before);
  openSavedRoutineSchedule(x).confirm.onclick();
  const scheduled=x.state();assert.deepEqual(scheduled.week,state.week);
  assert.equal(scheduled.timeline.minute,8635);
  assert.deepEqual(scheduled.routineSchedule,{version:1,createdAt:8635,at:8640,name:template.name,week:template.week});
  assert.deepEqual(loadMinuteGame(data.get(minuteSaveKey)),scheduled);
  assert.equal(data.get(key),JSON.stringify(template));assert.equal(data.get('routinebound-v1'),'legacy');
  assert.equal(x.get('template-name').value,'Borrador');
  assert.match(x.get('routine-schedule-note').textContent,/2030-01-07/);
  assert.equal(x.get('edit').disabled,true);assert.equal(x.get('copydays').disabled,true);assert.equal(x.get('defaultdays').disabled,true);
  assert.equal(openSavedRoutineApplication(x).confirm,undefined);
  assert.match(x.get('template-status').textContent,/Ya hay una rutina programada/);
  x.dispose();x=session({data});
  assert.deepEqual(x.state(),scheduled);assert.equal(x.get('routine-schedule-cancel').hidden,false);
  assert.match(x.get('routine-schedule-note').textContent,/Semana nueva/);
  data.set(key,JSON.stringify({...template,week:state.week}));
  x.click('plus5');x.drain();
  assert.equal(x.state().timeline.minute,8640);
  assert.deepEqual(x.state().week,template.week);assert.equal(x.state().routineSchedule,undefined);
  assert.equal(x.get('routine-schedule-cancel').hidden,true);
  assert.match(x.get('routine-schedule-note').textContent,/Se aplicó/);
  assert.equal(x.get('edit-action').value,'water');assert.equal(x.get('edit').disabled,false);
  assert.deepEqual(loadMinuteGame(data.get(minuteSaveKey)),x.state());
 }finally{x.dispose();}
});
test('scheduling is allowed during work; due notice and automatic activation preserve the existing shift',()=>{
 const {state,template,data}=scheduledRoutineUiFixture({place:'work',nextId:'rest'});
 const start=executeMinuteCommand(state,{type:'activity.start',id:'work',duration:10});assert(start.ok);
 const x=session({state:start.state,data});
 try{
  openSavedRoutineSchedule(x).confirm.onclick();
  assert.deepEqual(x.state().timeline,start.state.timeline);
  x.click('plus5');x.drain();
  assert.equal(x.state().timeline.minute,8640);assert(x.state().routineSchedule);
  assert.equal(x.state().timeline.activity.id,'work');assert.match(x.get('routine-schedule-note').textContent,/Pendiente: se aplicará/);
  x.click('plus5');x.drain();
  assert.equal(x.state().timeline.minute,8645);assert.equal(x.state().timeline.activity,null);
  assert.deepEqual(x.state().week,template.week);assert.equal(x.state().routineSchedule,undefined);
  assert.equal(BigInt(x.state().moneyCents)-BigInt(state.moneyCents),150n-1200n);
 }finally{x.dispose();}
});
test('schedule cancellation asks for confirmation and is durable without advancing',()=>{
 const {state,data}=scheduledRoutineUiFixture();let consent=false,failing=false;
 const x=session({state,data,confirmRoutine:()=>consent,failWrite:()=>failing});
 try{
  openSavedRoutineSchedule(x).confirm.onclick();const saved=x.state(),before=[...data];
  x.click('routine-schedule-cancel');assert.deepEqual(x.state(),saved);assert.deepEqual([...data],before);
  consent=true;failing=true;x.click('routine-schedule-cancel');
  assert.deepEqual(x.state(),saved);assert.deepEqual([...data],before);
  assert.match(x.get('template-status').textContent,/No se pudo guardar/);
  failing=false;x.click('routine-schedule-cancel');
  assert.deepEqual(x.state(),state);assert.deepEqual(loadMinuteGame(data.get(minuteSaveKey)),state);
  assert.equal(x.get('routine-schedule-cancel').hidden,true);assert.equal(x.focus(),x.get('routine-schedule-note'));
 }finally{x.dispose();}
});
test('failed scheduling leaves no pending record and permits retry',()=>{
 const {state,data}=scheduledRoutineUiFixture();let failing=false;
 const x=session({state,data,failWrite:()=>failing});
 try{
  const p=openSavedRoutineSchedule(x),before=[...data];failing=true;p.confirm.onclick();
  assert.deepEqual(x.state(),state);assert.deepEqual([...data],before);
  assert.equal(x.focus(),p.cancel);assert.match(x.get('template-status').textContent,/No se pudo guardar/);
  failing=false;p.confirm.onclick();assert(x.state().routineSchedule);
  assert.deepEqual(loadMinuteGame(data.get(minuteSaveKey)),x.state());
 }finally{x.dispose();}
});
test('stale template, active calendar or external save cannot silently confirm a schedule',()=>{
 for(const stale of ['template','calendar','save']){
  const {state,template,key,data}=scheduledRoutineUiFixture(),x=session({state,data});
  try{
   const p=openSavedRoutineSchedule(x);
   if(stale==='template')data.set(key,JSON.stringify({...template,name:'Otra'}));
   if(stale==='calendar'){
    x.get('edit-day').value='3';x.get('edit-hour').value='12';x.get('edit-action').value='sleep';x.click('edit');
   }
   if(stale==='save'){
    const next=executeMinuteCommand(state,{type:'routine.advance',minutes:1});assert(next.ok);
    data.set(minuteSaveKey,JSON.stringify(next.state));
   }
   const before=[...data],current=x.state();p.confirm.onclick();
   assert.deepEqual([...data],before);assert.deepEqual(x.state(),current);
   assert.match(x.get('template-status').textContent,/ha cambiado|cambió desde/);
  }finally{x.dispose();}
 }
});
test('cancelling while a jump is paused preserves its target and the active calendar',()=>{
 const {state,data}=scheduledRoutineUiFixture(),x=session({state,data});
 try{
  openSavedRoutineSchedule(x).confirm.onclick();x.click('hour');x.click('pause');
  const target=x.app.getTarget();assert.notEqual(target,null);
  x.click('routine-schedule-cancel');
  assert.equal(x.app.getTarget(),target);assert.equal(x.state().routineSchedule,undefined);
  assert.deepEqual(x.state().week,state.week);assert.equal(x.state().timeline.minute,state.timeline.minute);
  assert.deepEqual(loadMinuteGame(data.get(minuteSaveKey)),x.state());
 }finally{x.dispose();}
});
test('until wake respects a queued Monday change instead of extending the old sleep plan',()=>{
 const {state,data}=scheduledRoutineUiFixture({weekId:'sleep',nextId:'rest'});
 const r=executeMinuteCommand(state,{type:'routine.advance',minutes:1});assert(r.ok);
 const x=session({state:r.state,data});
 try{
  assert.equal(x.state().timeline.activity.id,'sleep');assert.equal(x.state().timeline.activity.end,8640);
  openSavedRoutineSchedule(x).confirm.onclick();
  x.click('finish');assert.equal(x.app.getTarget(),8640);x.drain();
  assert.equal(x.state().timeline.minute,8640);assert.equal(x.state().routineSchedule,undefined);
  assert.equal(x.state().week[0][0],'rest');
 }finally{x.dispose();}
});

test('keyboard time jump retains reachable status when an event interrupts another view',()=>{
 let from=createMinuteGame({food:true,walking:true});
 while(from.timeline.minute<5340){
  const r=executeMinuteCommand(from,{type:'routine.advance',minutes:Math.min(120,5340-from.timeline.minute)});
  assert.equal(r.ok,true);assert.ok(r.elapsed);assert.equal(r.state.event,null);from=r.state;
 }
 const pending=executeMinuteCommand(from,{type:'routine.advance',minutes:60});
 assert.equal(pending.code,'EVENT_PENDING');assert.equal(pending.state.event,'project');
 for(const mode of ['keyboard','navigate','pointer']){
  const x=session({state:from});
  try{
   x.click('tab-profile');x.get('hour').focus();
   x.get('hour').onclick({detail:mode==='pointer'?1:0});
   assert.equal(x.focus(),x.get(mode==='pointer'?'hour':'status'));
   if(mode==='navigate'){x.get('tab-journal').focus();x.click('tab-journal');}
   x.drain();
   assert.equal(x.focus(),x.get(mode==='navigate'?'tab-journal':mode==='pointer'?'hour':'status'));
   assert.deepEqual(x.state(),pending.state);
   assert.deepEqual(loadMinuteGame(x.data.get(minuteSaveKey)),pending.state);
   assert.equal(x.get('event').hidden,false);assert.equal(x.get('hour').disabled,true);
  }finally{x.dispose();}
 }
});

function keyboardDecisionFixtures(){
 let project=createMinuteGame({food:true,walking:true});
 while(project.timeline.minute<5340){const r=executeMinuteCommand(project,{type:'routine.advance',minutes:Math.min(120,5340-project.timeline.minute)});assert(r.ok&&r.elapsed&&!r.state.event);project=r.state;}
 let invitation=createMinuteGame({profile:'learning',walking:true,population:true,minute:1140,week:Array.from({length:7},()=>Array(24).fill('rest'))});
 invitation=executeMinuteCommand(invitation,{type:'initiative.configure',enabled:true}).state;
 return [['event',project,'event.resolve','accept','reject'],['invitation',invitation,'initiative.respond','invitation-accept','invitation-decline']];
}
test('keyboard answers and explicit jump resume preserve reachable focus and exact saved state',()=>{
 for(const [panel,fixture,type,yes,no] of keyboardDecisionFixtures())for(const accept of [true,false])for(const detail of [0,1]){
  const pending=executeMinuteCommand(fixture,{type:'routine.advance',minutes:60});assert(pending.ok);
  const answer=executeMinuteCommand(pending.state,{type,accept});assert(answer.ok);
  const end=executeMinuteCommand(answer.state,{type:'routine.advance',minutes:fixture.timeline.minute+60-answer.state.timeline.minute});assert(end.ok);
  const x=session({state:fixture});try{
   x.click('tab-profile');x.get('hour').focus();x.get('hour').onclick({detail});x.drain();assert.deepEqual(x.state(),pending.state);
   const button=x.get(accept?yes:no);button.focus();button.onclick({detail});
   assert.equal(x.get(panel).hidden,true);assert.equal(x.focus(),detail===0?x.get('resume'):button);
   assert.equal(x.queue.size,0);assert.equal(x.app.getTarget(),fixture.timeline.minute+60);assert.deepEqual(x.state(),answer.state);assert.deepEqual(loadMinuteGame(x.data.get(minuteSaveKey)),answer.state);
   x.get('resume').focus();x.get('resume').onclick({detail});assert.equal(x.focus(),detail===0?x.get('status'):x.get('resume'));x.drain();
   assert.deepEqual(x.state(),end.state);assert.deepEqual(loadMinuteGame(x.data.get(minuteSaveKey)),end.state);assert.equal(x.app.getTarget(),null);
  }finally{x.dispose();}
 }
});
test('keyboard invitation without a remaining jump goes to status; stale decision does not steal focus or write',()=>{
 const [,fixture,type,yes,no]=keyboardDecisionFixtures()[1];const pending=executeMinuteCommand(fixture,{type:'routine.advance',minutes:60}).state;
 for(const accept of [true,false]){
  const x=session({state:pending});try{
   const button=x.get(accept?yes:no);button.focus();button.onclick({detail:0});assert.equal(x.focus(),x.get('status'));assert.equal(x.app.getTarget(),null);assert.equal(x.queue.size,0);
   const answer=executeMinuteCommand(pending,{type,accept});assert(answer.ok);assert.deepEqual(x.state(),answer.state);
  }finally{x.dispose()}
 }
 const x=session({state:pending});try{
  const winner=JSON.stringify({...pending,moneyCents:'99999'});x.data.set(minuteSaveKey,winner);
  x.get(yes).focus();x.get(yes).onclick({detail:0});assert.equal(x.focus(),x.get(yes));assert.equal(x.data.get(minuteSaveKey),winner);assert.deepEqual(x.state(),pending);assert.equal(x.get('invitation').hidden,false);
 }finally{x.dispose()}
});
