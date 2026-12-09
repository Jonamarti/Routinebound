import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {encodeMinuteNeeds,readMinuteNeeds} from '../web/domain/minute-needs.mjs';
import {initialNeeds} from '../web/domain/needs.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
function run(state,command){
 const r=executeMinuteCommand(state,command);
 assert.ok(r.ok,r.code+': '+r.error);return r;
}
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
function addMinutes(a,b){
 for(const [id,n] of Object.entries(b))a[id]=(a[id]??0)+n;
 return a;
}
test('a meal slot consumes one meal, not an hour of repeated meals',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('eat')});
 const r=auto(s,60);
 assert.deepEqual(r.activityMinutes,{eat:25,rest:35});
 assert.equal(r.state.moneyCents,'44700');
 assert.equal(r.state.servedSlot,0);
 assert.equal(r.state.timeline.minute,60);
 assert.equal(r.receipts.filter(e=>e.reason==='activity.cost').length,1);
});
test('a discrete slot is not replayed after reload or chunked advance',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('eat')});
 const bulk=auto(s,60);
 const a=auto(s,12);
 assert.equal(a.state.servedSlot,null);
 const b=auto(loadMinuteGame(JSON.stringify(a.state)),20);
 assert.equal(b.state.servedSlot,0);
 const c=auto(loadMinuteGame(JSON.stringify(b.state)),28);
 assert.deepEqual(c.state,bulk.state);
 assert.deepEqual([...a.receipts,...b.receipts,...c.receipts],bulk.receipts);
 assert.deepEqual([...a.decisions,...b.decisions,...c.decisions],bulk.decisions);
});
test('cancelled meal can be retried if the scheduled slot has time',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('eat')});
 const a=auto(s,10);
 const c=run(a.state,{type:'activity.cancel'}).state;
 assert.equal(c.servedSlot,null);assert.equal(c.moneyCents,'45000');
 const b=auto(c,50);
 assert.deepEqual(b.activityMinutes,{eat:25,rest:25});
 assert.equal(b.state.moneyCents,'44700');
 assert.equal(b.state.timeline.minute,60);
});
test('routine work at a distant place requires arrival before paid work',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('work')});
 const a=auto(s,15);
 assert.equal(a.state.place,'home');assert.equal(a.paid,0);
 assert.equal(a.state.timeline.activity.id,'travel');
 assert.equal(a.state.timeline.activity.destination,'work');
 const b=auto(loadMinuteGame(JSON.stringify(a.state)),45);
 assert.equal(b.state.place,'work');
 assert.deepEqual(b.activityMinutes,{travel:15,work:30});
 assert.equal(b.paid,30);assert.equal(b.state.moneyCents,'45450');
});
test('scheduled travel anticipates the next activity and reserves no extra time after arrival',()=>{
 const week=weekOf('rest');week[1][0]='travel';week[1][1]='train';
 const s=createMinuteGame({profile:'learning',week});
 const a=auto(s,60);
 assert.equal(a.state.place,'gym');assert.deepEqual(a.activityMinutes,{travel:30,rest:30});
 const b=auto(a.state,60);
 assert.deepEqual(b.activityMinutes,{train:60});assert.ok(b.state.skills.judo>0);
});
test('manual travel remains cancellable and cannot arrive early or at an invalid destination',()=>{
 const s=createMinuteGame({profile:'basic'});
 assert.equal(executeMinuteCommand(s,{type:'activity.start',id:'travel',destination:'home'}).ok,false);
 assert.equal(executeMinuteCommand(s,{type:'activity.start',id:'travel',destination:'unknown'}).ok,false);
 const t=run(s,{type:'activity.start',id:'travel',destination:'gym'}).state;
 const a=run(t,{type:'advance',minutes:29});
 assert.equal(a.state.place,'home');
 const c=run(a.state,{type:'activity.cancel'});
 assert.equal(c.state.place,'home');assert.equal(c.state.timeline.minute,29);
 const b=run(t,{type:'advance',minutes:30});assert.equal(b.state.place,'gym');
});
test('ordinary care does not displace a scheduled paid work hour or sleep',()=>{
 for(const [id,place] of [['work','work'],['sleep','home']]){
  const s=createMinuteGame({profile:'basic',place,week:weekOf(id)});
  s.needs=encodeMinuteNeeds({...initialNeeds(),hydration:10});
  const r=auto(s,60);
  assert.deepEqual(r.activityMinutes,{[id]:60});
  assert.equal(r.paid,id==='work'?60:0);
 }
});
test('flexible time attends thirst with a single minute of drinking',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('rest')});
 s.needs=encodeMinuteNeeds({...initialNeeds(),hydration:20});
 const r=auto(s,60);
 assert.deepEqual(r.activityMinutes,{water:1,rest:59});
 assert.equal(readMinuteNeeds(r.state.needs).hydration,67.5);
 assert.equal(r.state.moneyCents,'45000');
});
test('unaffordable scheduled meal uses an explicit fallback without creating resources',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('eat')});s.moneyCents='0';
 const r=auto(s,60);
 assert.deepEqual(r.activityMinutes,{rest:60});
 assert.equal(r.decisions[0].reason,'unaffordable');
 assert.equal(r.state.servedSlot,null);assert.equal(r.state.moneyCents,'0');
});
test('a meal that cannot fit in a remaining slot is not partly consumed or charged',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('eat'),minute:50});
 const a=auto(s,10);
 assert.deepEqual(a.activityMinutes,{rest:10});
 assert.equal(a.decisions[0].reason,'insufficient_slot');
 assert.equal(a.state.moneyCents,'45000');
 const b=auto(a.state,25);
 assert.equal(b.state.moneyCents,'44700');assert.equal(b.state.servedSlot,1);
});
test('default week performs the ordinary life loop with reconciled wages and housing',t=>{
 const s=createMinuteGame({profile:'learning'});
 const r=auto(s,10080),needs=readMinuteNeeds(r.state.needs);
 assert.equal(r.state.timeline.minute,10080);
 assert.equal(r.activityMinutes.work,1800);assert.equal(r.paid,1800);
 assert.equal(r.activityMinutes.sleep>0,true);assert.equal(r.activityMinutes.eat>=16*25,true);
 assert.ok(r.activityMinutes.study>0&&r.activityMinutes.train>0&&r.activityMinutes.social>0);
 assert.ok(r.state.skills.coding>0&&r.state.skills.judo>0&&r.state.skills.social>0);
 assert.equal(r.receipts.filter(e=>e.reason==='daily.housing').length,7);
 assert.equal(r.receipts.filter(e=>e.reason==='activity.income').reduce((n,e)=>n+BigInt(e.deltaCents),0n),27000n);
 assert.equal(r.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),BigInt(r.state.moneyCents)-45000n);
 assert.ok(needs.health>0,JSON.stringify(needs));
 t.diagnostic(JSON.stringify({minutes:r.activityMinutes,health:needs.health,balance:r.state.moneyCents,skills:r.state.skills}));
});
test('weekly advance matches seven daily advances with save continuation',()=>{
 const s=createMinuteGame({profile:'learning'}),bulk=auto(s,10080);
 let current=s,minutes={},receipts=[],decisions=[];
 for(let day=0;day<7;day++){
  const r=auto(current,1440);current=loadMinuteGame(JSON.stringify(r.state));
  addMinutes(minutes,r.activityMinutes);receipts.push(...r.receipts);decisions.push(...r.decisions);
 }
 assert.deepEqual(current,bulk.state);assert.deepEqual(minutes,bulk.activityMinutes);
 assert.deepEqual(receipts,bulk.receipts);assert.deepEqual(decisions,bulk.decisions);
});
test('routine fast advance stops at an event before starting another activity',()=>{
 const s=createMinuteGame({place:'school',week:weekOf('study')});
 s.skills.coding=4.99;s.memory.coding=4.99;
 const a=auto(s,60);
 assert.equal(a.code,'EVENT_PENDING');assert.ok(a.elapsed>0&&a.elapsed<60);
 assert.equal(a.state.event,'project');assert.equal(a.state.timeline.activity.id,'study');
 const wait=auto(a.state,60);assert.equal(wait.elapsed,0);assert.deepEqual(wait.state,a.state);
 const resolved=run(a.state,{type:'event.resolve',accept:false});
 const b=auto(resolved.state,60-a.elapsed);assert.equal(b.state.timeline.minute,60);
});
test('routine edits validate slots, preserve active work and do not replay a served slot',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('eat')});
 const edited=run(s,{type:'routine.set',day:1,hour:1,id:'hygiene'}).state;
 assert.equal(edited.week[1][1],'hygiene');assert.equal(s.week[1][1],'eat');
 assert.equal(executeMinuteCommand(s,{type:'routine.set',day:7,hour:0,id:'eat'}).ok,false);
 const active=auto(edited,10);
 assert.equal(executeMinuteCommand(active.state,{type:'routine.set',day:1,hour:0,id:'rest'}).code,'ACTIVITY_BUSY');
 const served=auto(active.state,15);
 assert.equal(executeMinuteCommand(served.state,{type:'routine.set',day:1,hour:0,id:'hygiene'}).code,'SLOT_ALREADY_SERVED');
 const b=auto(served.state,95);
 assert.equal(b.state.timeline.minute,120);assert.equal(b.state.servedSlot,1);
 assert.equal(b.activityMinutes.hygiene,10);
});
test('sparse schedules and previous minute-lab format are rejected',()=>{
 const bad=weekOf('rest');delete bad[0][1];
 assert.throws(()=>createMinuteGame({week:bad}));
 const s=createMinuteGame();
 assert.throws(()=>loadMinuteGame(JSON.stringify({...s,version:'minute-lab-1'})));
});

test('bulk routine edits are atomic, validate the source day and clone workday arrays',()=>{
 const s=createMinuteGame({profile:'basic'});
 const copied=run(s,{type:'routine.copyWorkdays',day:6}).state;
 for(let i=0;i<5;i++){
  assert.deepEqual(copied.week[i],s.week[6]);assert.notEqual(copied.week[i],copied.week[6]);
 }
 assert.notEqual(copied.week[0],copied.week[1]);
 assert.equal(copied.timeline.minute,s.timeline.minute);
 assert.equal(copied.moneyCents,s.moneyCents);
 const restored=run(copied,{type:'routine.restore'}).state;
 assert.deepEqual(restored.week,s.week);
 const invalid=executeMinuteCommand(s,{type:'routine.copyWorkdays',day:7});
 assert.equal(invalid.ok,false);assert.equal(invalid.state,s);
});
test('bulk edits cannot replay a served meal or overwrite an active activity',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('eat')});
 s.week[6][0]='rest';
 const a=auto(s,10).state;
 assert.equal(executeMinuteCommand(a,{type:'routine.restore'}).code,'ACTIVITY_BUSY');
 const served=auto(a,15).state;
 assert.equal(served.servedSlot,0);
 for(const cmd of [{type:'routine.copyWorkdays',day:6},{type:'routine.restore'}]){
  const rejected=executeMinuteCommand(served,cmd);
  assert.equal(rejected.code,'SLOT_ALREADY_SERVED');assert.equal(rejected.state,served);
 }
});
