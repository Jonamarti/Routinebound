import test from 'node:test';
import assert from 'node:assert/strict';
import {activities} from '../web/engine.mjs';
import {initialNeeds,needKeys} from '../web/domain/needs.mjs';
import {createTimeline,startActivity,advanceActivity,cancelActivity} from '../web/domain/timeline.mjs';
import {NEED_SCALE,encodeMinuteNeeds,readMinuteNeeds,validateMinuteNeeds,advanceMinuteNeeds,minuteNeedEffects} from '../web/domain/minute-needs.mjs';

function run(state,id,duration,{step=5,until=duration}={}){
 let timeline=startActivity(createTimeline(),id,duration),needs=state;
 while(timeline.activity&&timeline.minute<until){
  const r=advanceActivity(timeline,until,{maxStep:step});
  needs=advanceMinuteNeeds(needs,r.slice,activities[id]);timeline=r.timeline;
 }
 return {timeline,needs};
}
test('initial physiology is represented in exact integer units',()=>{
 const state=encodeMinuteNeeds();
 assert.deepEqual(readMinuteNeeds(state),initialNeeds());
 assert.equal(state.hydration,85*NEED_SCALE);assert.ok(validateMinuteNeeds(state));
});
test('one minute of drinking provides the entire discrete hydration benefit',()=>{
 const state=encodeMinuteNeeds({...initialNeeds(),hydration:20});
 const r=run(state,'water',1);
 assert.equal(r.needs.hydration,state.hydration+50*NEED_SCALE-250);
 assert.equal(r.needs.satiety,state.satiety-300);
 assert.equal(r.timeline.minute,1);
});
test('food benefits are applied at completion rather than every tick',()=>{
 const state=encodeMinuteNeeds({...initialNeeds(),satiety:20,hydration:20});
 const partial=run(state,'eat',25,{until:20});
 assert.equal(partial.needs.satiety,state.satiety-20*300);
 const r=advanceActivity(partial.timeline,25);
 const final=advanceMinuteNeeds(partial.needs,r.slice,activities.eat);
 assert.equal(final.satiety,state.satiety-25*300+48*NEED_SCALE);
 assert.equal(final.hydration,state.hydration-25*250+36*NEED_SCALE);
 assert.equal(r.timeline.activity,null);
 assert.throws(()=>advanceActivity(r.timeline,26),{code:'NO_ACTIVE_ACTIVITY'});
});
test('hygiene applies the full benefit even with a ten-minute shower',()=>{
 const state=encodeMinuteNeeds({...initialNeeds(),hygiene:20});
 const r=run(state,'hygiene',10);
 assert.equal(r.needs.hygiene,state.hygiene-1000+55*NEED_SCALE);
});
test('continuous work consumes energy and needs proportionally',()=>{
 const state=encodeMinuteNeeds(),r=run(state,'work',15);
 assert.equal(readMinuteNeeds(r.needs).energy,83.5);
 assert.equal(readMinuteNeeds(r.needs).satiety,84.25);
 assert.equal(readMinuteNeeds(r.needs).hydration,84.375);
 assert.equal(readMinuteNeeds(r.needs).stress,10.75);
 assert.deepEqual(state,encodeMinuteNeeds());
});
test('slices and save continuation produce identical physiology across thresholds',()=>{
 const state=encodeMinuteNeeds({...initialNeeds(),satiety:16,hydration:16,hygiene:16,health:70,energy:10,stress:65});
 const direct=run(state,'sleep',480,{step:480});
 const minute=run(state,'sleep',480,{step:1});
 assert.deepEqual(minute,direct);
 let {timeline,needs}=JSON.parse(JSON.stringify(run(state,'sleep',480,{step:5,until:173})));
 while(timeline.activity){
  const r=advanceActivity(timeline,480);
  needs=advanceMinuteNeeds(needs,r.slice,activities.sleep);timeline=r.timeline;
 }
 assert.deepEqual({timeline,needs},direct);
});
test('cancelled meal gives no completion benefit',()=>{
 const state=encodeMinuteNeeds({...initialNeeds(),satiety:20});
 const partial=run(state,'eat',25,{until:10});
 assert.equal(cancelActivity(partial.timeline).timeline.minute,10);
 assert.equal(partial.needs.satiety,state.satiety-3000);
});
test('zero elapsed at a pending world boundary changes no needs',()=>{
 const state=encodeMinuteNeeds(),t=startActivity(createTimeline(),'work',15);
 const r=advanceActivity(t,15,{boundaries:[0]});
 assert.deepEqual(advanceMinuteNeeds(state,r.slice,activities.work),state);
});
test('deficits and stress cause bounded health loss, sleep permits recovery',()=>{
 const low=encodeMinuteNeeds({energy:0,satiety:0,hydration:0,hygiene:0,health:50,stress:95});
 assert.equal(readMinuteNeeds(run(low,'work',60).needs).health,48.2);
 const rested=encodeMinuteNeeds({...initialNeeds(),health:50});
 assert.equal(readMinuteNeeds(run(rested,'sleep',60).needs).health,50.35);
 for(const id of ['work','sleep','rest','water','eat','hygiene']){
  const r=run(low,id,480);assert.ok(validateMinuteNeeds(r.needs));
 }
});
test('invalid saved values, time slices and nonfinite effects are rejected',()=>{
 const state=encodeMinuteNeeds(),slice={id:'work',from:0,to:1,elapsed:1,completed:false};
 assert.throws(()=>validateMinuteNeeds({...state,energy:1.5}));
 assert.throws(()=>validateMinuteNeeds({...state,health:600001}));
 assert.throws(()=>encodeMinuteNeeds({...initialNeeds(),stress:NaN}));
 for(const patch of [{elapsed:-1},{elapsed:2},{from:-1},{to:0,elapsed:0,completed:true}]){
  assert.throws(()=>advanceMinuteNeeds(state,{...slice,...patch},activities.work));
 }
 assert.throws(()=>advanceMinuteNeeds(state,slice,{energy:NaN}));
 assert.throws(()=>advanceMinuteNeeds(state,slice,{energy:0.001}));
});

 // Independent minute recurrence for the integer-threshold candidate.
 // Rate construction and completion amounts are unchanged by this cut.
function thresholdOracle(state,slice,activity,secondary=null){
 const {continuous,completion}=minuteNeedEffects(slice.id,activity);
 const extra=secondary?minuteNeedEffects('water',secondary.activity).completion:{};
 const next={...state},bound=x=>Math.max(0,Math.min(600000,x));
 for(let t=1;t<=slice.elapsed;t++){
  for(const key of needKeys)if(key!=='health'){
   next[key]=bound(next[key]+continuous[key]+(slice.completed&&t===slice.elapsed?completion[key]:0)+(extra[key]??0));
  }
  const deficits=['energy','satiety','hydration','hygiene'].filter(k=>next[k]<90000).length;
  next.health=bound(next.health-deficits*40-(next.stress>540000?20:0)+(deficits===0&&next.stress<420000&&slice.id==='sleep'?35:0));
 }
 return next;
}
const thresholdState=()=>({energy:300000,satiety:300000,hydration:300000,hygiene:300000,stress:300000,health:300000});
const rateActivity=rates=>({energy:(rates.energy??0)/100,satiety:3+(rates.satiety??0)/100,
 hydration:2.5+(rates.hydration??0)/100,hygiene:1+(rates.hygiene??0)/100,stress:(rates.stress??0)/100});
const span=(id,elapsed,completed=false,from=0)=>({id,from,to:from+elapsed,elapsed,completed});
test('direct integer crossings match every strict threshold in both directions around first and final minutes',()=>{
 const cutoffs=[['energy',90000],['satiety',90000],['hydration',90000],['hygiene',90000],['stress',420000],['stress',540001]];
 for(const [key,cutoff] of cutoffs)for(const rate of [-1000,-251,-7,-1,0,1,7,251,1000])
 for(const elapsed of [2,3,15,60])for(const crossing of [1,2,elapsed,elapsed+1])for(const offset of [-1,0,1]){
  const state=thresholdState();state[key]=cutoff-rate*crossing+offset;
  // Some late high-stress crossings cannot start inside the legal range.
  if(state[key]<0||state[key]>600000)continue;
  const activity=rateActivity({[key]:rate}),slice=span('sleep',elapsed);
  assert.deepEqual(advanceMinuteNeeds(state,slice,activity),thresholdOracle(state,slice,activity),
   JSON.stringify({key,cutoff,rate,elapsed,crossing,offset}));
 }
});
test('simultaneous crossings and health saturation/reversal remain exact under mixed integer rates',()=>{
 let seed=81231;
 const rand=max=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%max;};
 const states=[0,1,89999,90000,90001,419999,420000,420001,539999,540000,540001,599999,600000];
 const simultaneous={energy:89000,satiety:91000,hydration:89000,hygiene:91000,stress:421000,health:599999};
 const activity=rateActivity({energy:100,satiety:-100,hydration:100,hygiene:-100,stress:-100});
 for(const elapsed of [9,10,11,12,10080]){
  const slice=span('sleep',elapsed,true);
  assert.deepEqual(advanceMinuteNeeds(simultaneous,slice,activity),thresholdOracle(simultaneous,slice,activity));
 }
 for(let i=0;i<120;i++){
  const state=Object.fromEntries(needKeys.map(k=>[k,i%2?rand(600001):states[rand(states.length)]]));
  const rates=Object.fromEntries(needKeys.filter(k=>k!=='health').map(k=>[k,rand(16001)-8000]));
  const activity=rateActivity(rates),elapsed=[0,1,2,15,480,1440,10080][i%7],completed=elapsed>0&&i%3===0;
  const slice=span(i%2?'sleep':'work',elapsed,completed);
  const original=structuredClone(state),actual=advanceMinuteNeeds(state,slice,activity);
  assert.deepEqual(actual,thresholdOracle(state,slice,activity),'case '+i);
  assert.deepEqual(state,original);
  const cut=Math.floor(elapsed/2);
  if(cut>0)assert.deepEqual(advanceMinuteNeeds(advanceMinuteNeeds(state,span(slice.id,cut),activity),
   span(slice.id,elapsed-cut,completed,cut),activity),actual);
 }
});
test('discrete completion and concurrent water preserve exact final minute effects after threshold optimization',()=>{
 for(const id of ['eat','hygiene','water','sleep','work'])for(const elapsed of [1,2,15,60,1440]){
  const state={energy:89999,satiety:90300,hydration:90250,hygiene:90100,stress:540001,health:1};
  const slice=span(id,elapsed,true,1439),activity=activities[id];
  const actual=advanceMinuteNeeds(state,slice,activity);
  assert.deepEqual(actual,thresholdOracle(state,slice,activity));
  if(elapsed===1){
   const water={id:'water',activity:activities.water};
   assert.deepEqual(advanceMinuteNeeds(state,slice,activity,water),thresholdOracle(state,slice,activity,water));
  }
 }
});
