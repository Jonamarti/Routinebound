import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {readMinuteNeeds,encodeMinuteNeeds} from '../web/domain/minute-needs.mjs';
import {initialNeeds} from '../web/domain/needs.mjs';
import {advanceLearningMinute,validateMinuteLearning} from '../web/domain/learning.mjs';

function run(s,command){
 const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;
}
function start(s,id,options={}){
 return run(s,{type:'activity.start',id,...options}).state;
}
test('a quarter hour of work connects time, pay and physiology',()=>{
 const s=createMinuteGame({place:'work',profile:'basic'}),a=start(s,'work',{duration:15});
 const r=run(a,{type:'advance',minutes:60});
 assert.equal(r.state.timeline.minute,15);assert.equal(r.elapsed,15);assert.equal(r.paid,15);
 assert.equal(r.state.moneyCents,'45225');assert.equal(readMinuteNeeds(r.state.needs).energy,83.5);
 assert.equal(r.state.timeline.activity,null);assert.equal(r.completed,true);
 assert.equal(s.timeline.minute,0);assert.equal(s.moneyCents,'45000');
});
test('paid presence and effective practice are independently recorded',()=>{
 const s=createMinuteGame({place:'work',profile:'basic'});
 const a=run(start(s,'work',{duration:480,practicePercent:75}),{type:'advance',minutes:480});
 assert.equal(a.elapsed,480);assert.equal(a.paid,480);assert.equal(a.practice,360);
 assert.equal(a.state.moneyCents,'52200');
});
test('reduced effective study gives less skill at identical elapsed time',()=>{
 const s=createMinuteGame({place:'school',profile:'learning'});
 const full=run(start(s,'study',{practicePercent:100}),{type:'advance',minutes:60});
 const partial=run(start(s,'study',{practicePercent:50}),{type:'advance',minutes:60});
 const none=run(start(s,'study',{practicePercent:0}),{type:'advance',minutes:60});
 assert.equal(full.elapsed,partial.elapsed);assert.equal(partial.practice,30);
 assert.ok(full.state.skills.coding>partial.state.skills.coding&&partial.state.skills.coding>0);
 assert.equal(none.state.skills.coding,0);assert.equal(none.state.idle.coding,60);
 assert.deepEqual(full.state.needs,partial.state.needs);
 assert.equal(full.state.moneyCents,partial.state.moneyCents);
});
test('disabled learning freezes skills, memory and inactivity',()=>{
 const s=createMinuteGame({place:'gym',profile:'basic'});
 s.skills.judo=10;s.memory.judo=20;s.idle.judo=30;
 const r=run(start(s,'train'),{type:'advance',minutes:90});
 for(const k of ['skills','memory','idle'])assert.deepEqual(r.state[k],s[k]);
 assert.equal(r.practice,90);
});
test('learning uses actual minutes and non-practised skills decay',()=>{
 const s=createMinuteGame({profile:'learning'});
 s.skills.judo=40;s.memory.judo=50;
 const next=advanceLearningMinute(s,'coding',0.8);
 assert.ok(next.skills.coding>0&&next.skills.coding<0.1);
 assert.ok(next.skills.judo<40);assert.equal(next.idle.judo,1);assert.equal(next.idle.coding,0);
 assert.equal(s.skills.coding,0);assert.ok(validateMinuteLearning(next));
 assert.throws(()=>advanceLearningMinute(s,'unknown',1));
 assert.throws(()=>advanceLearningMinute(s,'coding',NaN));
});
test('meals charge and grant benefits only once on completion',()=>{
 const s=createMinuteGame({profile:'basic'});
 s.needs=encodeMinuteNeeds({...initialNeeds(),satiety:20,hydration:20});
 const a=run(start(s,'eat'),{type:'advance',minutes:20});
 assert.equal(a.state.moneyCents,'45000');assert.equal(readMinuteNeeds(a.state.needs).satiety,19);
 const b=run(loadMinuteGame(JSON.stringify(a.state)),{type:'advance',minutes:5});
 assert.equal(b.state.moneyCents,'44700');assert.equal(readMinuteNeeds(b.state.needs).satiety,66.75);
 assert.equal(b.receipts.filter(e=>e.reason==='activity.cost').length,1);
 assert.equal(executeMinuteCommand(b.state,{type:'advance',minutes:1}).ok,false);
});
test('drinking takes one minute and supplies a full hydration effect',()=>{
 const s=createMinuteGame({profile:'basic'});s.needs=encodeMinuteNeeds({...initialNeeds(),hydration:20});
 const r=run(start(s,'water'),{type:'advance',minutes:1});
 assert.equal(r.elapsed,1);assert.equal(r.state.needs.hydration,s.needs.hydration+300000-250);
 assert.equal(r.state.moneyCents,s.moneyCents);
});
test('midnight housing posts exactly once while a paid activity continues',()=>{
 const s=createMinuteGame({place:'work',profile:'basic',minute:1430});
 const a=start(s,'work',{duration:30});
 const r=run(a,{type:'advance',minutes:30});
 assert.equal(r.state.moneyCents,'44250');assert.equal(r.state.timeline.minute,1460);
 assert.equal(r.receipts.filter(e=>e.reason==='daily.housing').length,1);
 const first=run(a,{type:'advance',minutes:10});
 const last=run(loadMinuteGame(JSON.stringify(first.state)),{type:'advance',minutes:20});
 assert.deepEqual(last.state,r.state);assert.deepEqual([...first.receipts,...last.receipts],r.receipts);
});
test('save continuation and minute-by-minute advancement match a whole training block',()=>{
 const s=start(createMinuteGame({place:'gym',profile:'learning'}),'train',{practicePercent:73});
 const bulk=run(s,{type:'advance',minutes:90});
 let current=s,practice=0;
 for(let i=0;i<90;i++){
  const r=run(current,{type:'advance',minutes:1});current=r.state;practice+=r.practice;
  if(i===41)current=loadMinuteGame(JSON.stringify(current));
 }
 assert.deepEqual(current,bulk.state);assert.equal(practice,bulk.practice);assert.equal(practice,65);
});
test('event interrupts an ongoing activity and resumes after decision',()=>{
 const s=createMinuteGame({place:'school'});
 s.skills.coding=4.99;s.memory.coding=4.99;
 const a=run(start(s,'study'),{type:'advance',minutes:60});
 assert.equal(a.code,'EVENT_PENDING');assert.equal(a.state.event,'project');
 assert.ok(a.elapsed>0&&a.elapsed<60);assert.ok(a.state.timeline.activity);
 const wait=run(a.state,{type:'advance',minutes:60});assert.equal(wait.elapsed,0);assert.deepEqual(wait.state,a.state);
 const resolved=run(a.state,{type:'event.resolve',accept:true});
 assert.equal(resolved.elapsed,0);assert.equal(resolved.state.moneyCents,'44000');
 const b=run(resolved.state,{type:'advance',minutes:60});
 assert.equal(b.state.timeline.minute,60);assert.equal(b.state.event,null);assert.equal(b.state.timeline.activity,null);
});
test('cancellation keeps elapsed time and pay but not unearned meal effects',()=>{
 const s=start(createMinuteGame({place:'work',profile:'basic'}),'work',{duration:60});
 const r=run(s,{type:'advance',minutes:15});
 const c=run(r.state,{type:'activity.cancel'});
 assert.equal(c.state.timeline.minute,15);assert.equal(c.state.moneyCents,'45225');assert.equal(c.state.timeline.activity,null);
 const meal=start(createMinuteGame({profile:'basic'}),'eat');
 const half=run(meal,{type:'advance',minutes:10});
 const stop=run(half.state,{type:'activity.cancel'});
 assert.equal(stop.state.moneyCents,'45000');assert.deepEqual(stop.state.needs,half.state.needs);
});
test('invalid actions are atomic and ordinary affordability blocks preserve elapsed time',()=>{
 const s=createMinuteGame({profile:'basic'});
 for(const command of [{type:'activity.start',id:'work'},{type:'activity.start',id:'eat',duration:1},{type:'activity.start',id:'rest',practicePercent:100},{type:'advance',minutes:1}]){
  const r=executeMinuteCommand(s,command);assert.equal(r.ok,false);assert.equal(r.state,s);
 }
 const late=createMinuteGame({profile:'basic',minute:1430});late.moneyCents='300';
 const meal=start(late,'eat');
 const failed=executeMinuteCommand(meal,{type:'advance',minutes:25});
 assert.equal(failed.ok,true);assert.equal(failed.code,'INSUFFICIENT_FUNDS');
 assert.equal(failed.elapsed,24);assert.equal(failed.state.timeline.minute,1454);
 assert.equal(failed.state.moneyCents,'-900');
 assert.equal(failed.receipts.filter(e=>e.reason==='daily.housing').length,1);
 assert.equal(failed.receipts.filter(e=>e.reason==='activity.cost').length,0);
 const first=run(meal,{type:'advance',minutes:10});
 const last=run(first.state,{type:'advance',minutes:15});
 assert.deepEqual(last.state,failed.state);
 const blocked=run(failed.state,{type:'advance',minutes:1});
 assert.equal(blocked.elapsed,0);assert.deepEqual(blocked.state,failed.state);
 const cancelled=run(blocked.state,{type:'activity.cancel'});
 assert.equal(cancelled.state.timeline.activity,null);
});
test('new format rejects stale legacy state and tampered active activity',()=>{
 const s=start(createMinuteGame(),'water');
 assert.throws(()=>loadMinuteGame(JSON.stringify({...s,hour:0})));
 const bad=structuredClone(s);bad.timeline.activity.end=2;
 assert.throws(()=>loadMinuteGame(JSON.stringify(bad)));
});
