import test from 'node:test';
import assert from 'node:assert/strict';
import {activities} from '../web/engine.mjs';
import {initialNeeds} from '../web/domain/needs.mjs';
import {createTimeline,startActivity,advanceActivity,cancelActivity} from '../web/domain/timeline.mjs';
import {NEED_SCALE,encodeMinuteNeeds,readMinuteNeeds,validateMinuteNeeds,advanceMinuteNeeds} from '../web/domain/minute-needs.mjs';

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
