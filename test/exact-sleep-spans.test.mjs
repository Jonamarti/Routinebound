import test from 'node:test';
import assert from 'node:assert/strict';
import {activities} from '../web/engine.mjs';
import {NEED_SCALE,advanceMinuteNeeds,minuteNeedEffects,encodeMinuteNeeds} from '../web/domain/minute-needs.mjs';
import {advanceLearningMinute,advanceIdleLearningMinutes,skillKeys} from '../web/domain/learning.mjs';
import {needKeys,initialNeeds} from '../web/domain/needs.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
import {createMinuteFood,planMinuteFood,forecastMinuteFood} from '../web/domain/minute-food.mjs';

const clamp=n=>Math.max(0,Math.min(100*NEED_SCALE,n));
// Frozen pre-span per-minute physiology loop. Includes discrete completion.
function reference(state,slice,activity,secondary=null){
 const {continuous,completion}=minuteNeedEffects(slice.id,activity);
 const extra=secondary?minuteNeedEffects('water',secondary.activity).completion:{};
 const next={...state};
 for(let i=0;i<slice.elapsed;i++){
  const last=slice.completed&&i===slice.elapsed-1;
  for(const k of needKeys.filter(k=>k!=='health'))next[k]=clamp(next[k]+continuous[k]+(last?completion[k]:0)+(extra[k]??0));
  const deficits=['energy','satiety','hydration','hygiene'].filter(k=>next[k]<15*NEED_SCALE).length;
  next.health=clamp(next.health-deficits*40-(next.stress>90*NEED_SCALE?20:0)
   +(deficits===0&&next.stress<70*NEED_SCALE&&slice.id==='sleep'?35:0));
 }
 return next;
}
function seeded(){
 let n=104;
 return max=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n%max;};
}
test('threshold spans equal the frozen minute recurrence across seeded and boundary cases',()=>{
 const rng=seeded();
 const ids=['sleep','work','rest','water','eat','hygiene','train','study','social','travel'];
 const edges=[0,1,89999,90000,90001,419999,420000,420001,539999,540000,540001,599999,600000];
 for(const id of ids)for(let i=0;i<100;i++){
  const state=Object.fromEntries(needKeys.map(k=>[k,i<40?edges[rng(edges.length)]:rng(600001)]));
  const elapsed=[1,2,15,60,480,1440,10080][i%7],slice={id,from:0,to:elapsed,elapsed,completed:i%2===0};
  assert.deepEqual(advanceMinuteNeeds(state,slice,activities[id]),reference(state,slice,activities[id]),id+' '+i);
 }
});
test('health saturation followed by reversal and exact stress/deficit crossings',()=>{
 const s=encodeMinuteNeeds({...initialNeeds(),energy:4,satiety:16,hydration:17,hygiene:15.2,health:99.99,stress:70.02});
 const slice={id:'sleep',from:0,to:720,elapsed:720,completed:true};
 assert.deepEqual(advanceMinuteNeeds(s,slice,activities.sleep),reference(s,slice,activities.sleep));
 const custom={energy:100,satiety:100,hydration:100,hygiene:100,stress:100};
 const state=encodeMinuteNeeds({...initialNeeds(),energy:1,satiety:1,hydration:1,hygiene:1,health:.01,stress:10});
 assert.deepEqual(advanceMinuteNeeds(state,slice,custom),reference(state,slice,custom));
});
test('secondary water and zero elapsed retain original physiology',()=>{
 const s=encodeMinuteNeeds({...initialNeeds(),hydration:10});
 const slice={id:'work',from:0,to:1,elapsed:1,completed:true},water={id:'water',activity:activities.water};
 assert.deepEqual(advanceMinuteNeeds(s,slice,activities.work,water),reference(s,slice,activities.work,water));
 assert.deepEqual(advanceMinuteNeeds(s,{...slice,to:0,elapsed:0,completed:false},activities.work),s);
});
test('idle learning span preserves exact float recurrence and saturated idle counter',()=>{
 const s=createMinuteGame({profile:'learning'});
 s.skills={coding:75,judo:1,social:18};s.memory={coding:80,judo:50,social:70};
 s.idle={coding:0,judo:5999999999,social:4000};
 for(const n of [0,1,15,480,1440]){
  let reference=s;for(let i=0;i<n;i++)reference=advanceLearningMinute(reference,null,0);
  const expected={skills:reference.skills,memory:reference.memory,idle:reference.idle};
  assert.deepEqual(advanceIdleLearningMinutes(s,n),expected);
 }
 assert.throws(()=>advanceIdleLearningMinutes(s,-1));
});
function run(s,command){const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;}
test('sleep span equals individual minute commands, including midnight, reload and hydration option',()=>{
 for(const profile of ['basic','learning','full']){
  let s=createMinuteGame({profile,minute:1430});
  s.skills={coding:75,judo:1,social:18};s.memory={coding:80,judo:50,social:70};
  s.idle={coding:0,judo:5999999999,social:4000};
  s.needs=encodeMinuteNeeds({...initialNeeds(),energy:10,satiety:16,hydration:10,stress:95,health:55});
  s=run(s,{type:'hydration.configure',enabled:true}).state;
  const start=run(s,{type:'activity.start',id:'sleep',duration:480}).state,original=structuredClone(start);
  const bulk=run(start,{type:'advance',minutes:480});
  let current=start,elapsed=0,receipts=[];
  for(let i=0;i<480;i++){
   const r=run(current,{type:'advance',minutes:1});current=r.state;elapsed+=r.elapsed;receipts.push(...r.receipts);
   if(i===172)current=loadMinuteGame(JSON.stringify(current));
  }
  assert.deepEqual(bulk.state,current);assert.deepEqual(bulk.receipts,receipts);
  assert.deepEqual(bulk.activityMinutes,{sleep:elapsed});
  assert.equal(bulk.paid,0);assert.equal(bulk.practice,0);assert.equal(bulk.completed,true);
  assert.equal(receipts.filter(x=>x.reason==='daily.housing').length,1);
  assert.deepEqual(start,original);
  const first=run(start,{type:'advance',minutes:173});
  const remainder=run(loadMinuteGame(JSON.stringify(first.state)),{type:'advance',minutes:307});
  assert.deepEqual(remainder.state,bulk.state);assert.deepEqual([...first.receipts,...remainder.receipts],bulk.receipts);
 }
});
test('sleep midnight overflow rejects entire transaction rather than committing a partial span',()=>{
 const s=createMinuteGame({profile:'learning',minute:1430});
 s.moneyCents='-'+maxMoneyCents;
 const start=run(s,{type:'activity.start',id:'sleep',duration:60}).state;
 const r=executeMinuteCommand(start,{type:'advance',minutes:60});
 assert.equal(r.ok,false);assert.equal(r.code,'MONEY_OVERFLOW');assert.equal(r.state,start);
});

// Independent one-minute command oracle: never enters the multi-minute span.
function compareIdleSpan(start,minutes){
 const original=structuredClone(start),bulk=run(start,{type:'advance',minutes});
 let current=start,elapsed=0,receipts=[],water=0,secondaryWater=0;
 for(let i=0;i<minutes;i++){
  const r=run(current,{type:'advance',minutes:1});
  current=r.state;elapsed+=r.elapsed;receipts.push(...r.receipts);
  water+=r.automaticWaterMinutes??0;secondaryWater+=r.secondaryMinutes?.water??0;
  if(i===17)current=loadMinuteGame(JSON.stringify(current));
 }
 assert.deepEqual(bulk.state,current);assert.deepEqual(bulk.receipts,receipts);
 assert.equal(bulk.elapsed,elapsed);assert.equal(bulk.elapsed,minutes);
 assert.deepEqual(bulk.activityMinutes,{[start.timeline.activity.id]:minutes});
 assert.equal(bulk.automaticWaterMinutes??0,water);
 assert.equal(bulk.secondaryMinutes?.water??0,secondaryWater);
 assert.equal(bulk.paid,0);assert.equal(bulk.practice,0);
 assert.equal(bulk.state.timeline.activity,null);
 assert.equal(bulk.completed,true);assert.deepEqual(start,original);
 return bulk;
}
test('idle sleep spans preserve food expiration, restock, weekly budget and housing',()=>{
 // The refrigerated lot expires seven minutes after a midnight. A second
 // fixture crosses the weekly budget reset with existing purchase history.
 let food=createMinuteFood(7);
 food=planMinuteFood(food,'domestic.buy',{quantities:{rice:14,vegetables:14}},7,'work','45000').food;
 food=planMinuteFood(food,'domestic.store',{},7,'home','45000').food;
 food=planMinuteFood(food,'domestic.cook',{quantity:14},7,'home','45000').food;
 for(const minute of [5750,8630]){
  let s=createMinuteGame({profile:'full',minute,food:true});
  s.food=forecastMinuteFood(food,7,minute);s.moneyCents='41920';
  s=run(s,{type:'hydration.configure',enabled:true}).state;
  const start=run(s,{type:'activity.start',id:'sleep',duration:120}).state;
  const bulk=compareIdleSpan(start,120);
  assert.equal(bulk.state.food.homeWaste.meal,8);
  assert.equal(bulk.state.food.cooked,14);
  assert.equal(bulk.state.food.weekSpentCents,minute===8630?'0':'3080');
  assert.equal(bulk.receipts.filter(r=>r.reason==='daily.housing').length,1);
  assert.equal(bulk.automaticWaterMinutes??0,0);
 }
});
test('rest spans stop exactly before automatic drinks at strict threshold boundaries',()=>{
 for(const hydration of [30*NEED_SCALE-1,30*NEED_SCALE,30*NEED_SCALE+250,30*NEED_SCALE+251]){
  let s=createMinuteGame({profile:'full',minute:1430,food:true});
  s.needs.hydration=hydration;
  s.skills={coding:75,judo:1,social:18};s.memory={coding:80,judo:50,social:70};
  s=run(s,{type:'hydration.configure',enabled:true}).state;
  const start=run(s,{type:'activity.start',id:'rest',duration:1500}).state;
  const bulk=compareIdleSpan(start,1500);
  assert.ok(bulk.automaticWaterMinutes>=2);
  assert.equal(bulk.secondaryMinutes.water,bulk.automaticWaterMinutes);
 }
});
test('rest without automatic hydration and a reserved manual drink preserve exact effects',()=>{
 for(const manual of [false,true]){
  const s=createMinuteGame({profile:'learning',minute:1430});
  s.needs.hydration=10*NEED_SCALE;
  let start=run(s,{type:'activity.start',id:'rest',duration:480}).state;
  if(manual)start=run(start,{type:'secondary.start',id:'water'}).state;
  const bulk=compareIdleSpan(start,480);
  assert.equal(bulk.automaticWaterMinutes??0,0);
  assert.equal(bulk.secondaryMinutes?.water??0,manual?1:0);
 }
});
test('idle food spans remain atomic on a midnight settlement overflow',()=>{
 const s=createMinuteGame({profile:'full',minute:1430,food:true});
 s.moneyCents='-'+maxMoneyCents;
 const start=run(s,{type:'activity.start',id:'sleep',duration:60}).state;
 const original=structuredClone(start);
 const r=executeMinuteCommand(start,{type:'advance',minutes:60});
 assert.equal(r.ok,false);assert.equal(r.code,'MONEY_OVERFLOW');assert.equal(r.state,start);
 assert.deepEqual(start,original);
});

 // Frozen M2c4 learning recurrence; do not use either optimized entry
 // point as the oracle. Includes the original practice arithmetic.
function legacyLearningMinute(s,skill,quality){
 const bound=n=>Math.max(0,Math.min(100,n));
 const next={skills:{...s.skills},memory:{...s.memory},idle:{...s.idle}};
 for(const k of skillKeys){
  if(skill===k&&quality>0){
   const h=quality*(1+s.memory[k]/200)/60;
   next.skills[k]=bound(s.skills[k]+(100-s.skills[k])*(1-Math.exp(-.012*h)));
   next.memory[k]=Math.max(s.memory[k],next.skills[k]);next.idle[k]=0;
  }else{
   const floor=Math.min(s.skills[k],s.memory[k]*.25);
   const rate=.00006+.0009*Math.exp(-s.idle[k]/4320);
   next.skills[k]=bound(floor+(s.skills[k]-floor)*Math.exp(-rate/60));
   next.idle[k]=Math.min(6_000_000_000,s.idle[k]+1);
  }
 }
 return next;
}
test('stationary learning minute preserves signed zero, memory floor, practice and saturation exactly',()=>{
 const values=[[-0,-0],[0,100],[Number.MIN_VALUE,0.5],[1,8],[25,100],[25+1e-14,100],[80,80],[100,100]];
 for(const [value,memory] of values)for(const idle of [-0,0,4320,5999999999,6000000000]){
  const s={skills:{coding:value,judo:value,social:value},memory:{coding:memory,judo:memory,social:memory},idle:{coding:idle,judo:idle,social:idle}};
  const original=structuredClone(s);
  for(const skill of [null,...skillKeys])for(const quality of [0,.001,.5,1]){
   const actual=advanceLearningMinute(s,skill,quality);
   assert.deepEqual(actual,legacyLearningMinute(s,skill,quality));
   assert.notEqual(actual.skills,s.skills);assert.notEqual(actual.memory,s.memory);assert.notEqual(actual.idle,s.idle);
  }
  assert.deepEqual(s,original);
 }
});
test('idle learning fast forward matches the frozen recurrence on mixed stationary and decaying skills',()=>{
 const rng=seeded();
 for(let i=0;i<60;i++){
  const memory={},skills={},idle={};
  for(const [j,k] of skillKeys.entries()){
   memory[k]=rng(10001)/100;
   skills[k]=j===0?memory[k]*.25:j===1?memory[k]*.125:memory[k]*(.25+.75*rng(1001)/1000);
   idle[k]=i%3===0?6000000000-rng(100):rng(86400);
  }
  const s={skills,memory,idle};
  const original=structuredClone(s),minutes=[0,1,2,15,480,1440,10080][i%7];
  let expected=s;
  for(let j=0;j<minutes;j++)expected=legacyLearningMinute(expected,null,0);
  const actual=advanceIdleLearningMinutes(s,minutes);
  assert.deepEqual(actual,expected,'fixture '+i+' minutes '+minutes);
  const split=Math.floor(minutes/2);
  assert.deepEqual(advanceIdleLearningMinutes(advanceIdleLearningMinutes(s,split),minutes-split),actual);
  assert.deepEqual(s,original);
 }
});
test('stationary signed zero is normalized only after elapsed time; invalid inputs still reject',()=>{
 const s={skills:{coding:-0,judo:25,social:0},memory:{coding:-0,judo:100,social:100},idle:{coding:-0,judo:5999999999,social:6000000000}};
 assert.deepEqual(advanceIdleLearningMinutes(s,0),s);
 for(const minutes of [1,15,10080]){
  let expected=s;
  for(let i=0;i<minutes;i++)expected=legacyLearningMinute(expected,null,0);
  const actual=advanceIdleLearningMinutes(s,minutes);
  assert.deepEqual(actual,expected);assert(Object.is(actual.skills.coding,0));assert.equal(actual.idle.judo,6000000000);
 }
 for(const minutes of [-1,1.5,10081,Infinity])assert.throws(()=>advanceIdleLearningMinutes(s,minutes),{code:'INVALID_PRACTICE'});
 assert.throws(()=>advanceIdleLearningMinutes({...s,skills:{...s.skills,coding:NaN}},1),{code:'INVALID_MINUTE_LEARNING'});
 assert.throws(()=>advanceLearningMinute(s,'unknown',0),{code:'INVALID_PRACTICE'});
});
