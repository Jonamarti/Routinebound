import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_MINUTE} from '../web/domain/clock.mjs';
import {createTimeline,validateTimeline,startActivity,activityProgress,advanceActivity,cancelActivity} from '../web/domain/timeline.mjs';

test('activity starts without elapsed time or mutation',()=>{
 const t=createTimeline(25),a=startActivity(t,'cook',150);
 assert.deepEqual(t,{minute:25,activity:null});
 assert.deepEqual(activityProgress(a),{id:'cook',elapsed:0,remaining:150,duration:150});
});
test('activity progresses across slices and finishes exactly once',()=>{
 let t=startActivity(createTimeline(59),'water',1);
 const r=advanceActivity(t,70);
 assert.deepEqual(r.slice,{id:'water',from:59,to:60,elapsed:1,completed:true});
 assert.deepEqual(r.timeline,{minute:60,activity:null});
 assert.throws(()=>advanceActivity(r.timeline,70),{code:'NO_ACTIVE_ACTIVITY'});
});
test('world boundary interrupts progress without completing the action',()=>{
 const t=startActivity(createTimeline(1438),'sleep',480);
 const r=advanceActivity(t,2000,{boundaries:[1440]});
 assert.equal(r.timeline.minute,1440);assert.equal(r.slice.completed,false);
 assert.equal(activityProgress(r.timeline).remaining,478);
});
test('a pending boundary consumes no simulated time',()=>{
 const t=startActivity(createTimeline(5),'study',60);
 const r=advanceActivity(t,65,{boundaries:[5]});
 assert.deepEqual(r.timeline,t);assert.equal(r.slice.elapsed,0);
});
test('save and resume midway preserves the exact completed duration',()=>{
 const start=startActivity(createTimeline(100),'cook',150);
 function run(t,limit,step){
  let elapsed=0,completions=0;
  while(t.activity&&t.minute<limit){
   const r=advanceActivity(t,limit,{maxStep:step});
   assert.ok(r.slice.elapsed>0);elapsed+=r.slice.elapsed;
   completions+=Number(r.slice.completed);t=r.timeline;
  }
  return {t,elapsed,completions};
 }
 const direct=run(start,250,5),first=run(start,173,1);
 const loaded=JSON.parse(JSON.stringify(first.t));assert.ok(validateTimeline(loaded));
 const rest=run(loaded,250,5);
 assert.deepEqual(rest.t,direct.t);assert.equal(first.elapsed+rest.elapsed,150);
 assert.equal(first.completions+rest.completions,1);
});
test('cancellation preserves elapsed time and permits a new action',()=>{
 const a=startActivity(createTimeline(5),'work',60);
 const {timeline}=advanceActivity(a,30,{maxStep:25});
 const r=cancelActivity(timeline);
 assert.equal(r.cancelled.elapsed,25);assert.equal(r.timeline.minute,30);
 assert.equal(startActivity(r.timeline,'rest',10).activity.end,40);
});
test('invalid starts, overlap and clock overflow are rejected',()=>{
 const t=createTimeline();
 for(const duration of [0,-1,0.5,NaN])assert.throws(()=>startActivity(t,'cook',duration));
 assert.throws(()=>startActivity(t,'',1));
 assert.throws(()=>startActivity(startActivity(t,'cook',10),'work',1),{code:'ACTIVITY_BUSY'});
 assert.throws(()=>startActivity(createTimeline(MAX_MINUTE),'sleep',1),{code:'CLOCK_OVERFLOW'});
});
test('invalid saved activity bounds are rejected',()=>{
 for(const t of [{minute:0},{minute:-1,activity:null},{minute:10,activity:{id:'cook',start:11,end:20}},
 {minute:20,activity:{id:'cook',start:10,end:20}},{minute:10,activity:{id:'cook',start:0,end:MAX_MINUTE+1}}])
 assert.throws(()=>validateTimeline(t));
});
