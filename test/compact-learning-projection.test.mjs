import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceMinuteNeeds,createContinuousNeedsProjection,encodeMinuteNeeds,readMinuteNeeds} from '../web/domain/minute-needs.mjs';
import {advanceReducedLearningSpan,advanceReducedIdleLearning,compactLearningRules} from '../web/domain/compact-learning.mjs';
import {learningQuality} from '../web/domain/needs.mjs';
import {learn,skillKeys} from '../web/domain/learning.mjs';
import {minuteActivities} from '../web/application/minute-engine.mjs';

const seeded=()=>({skills:{coding:45,judo:1,social:90},memory:{coding:80,judo:15,social:95},idle:{coding:4319,judo:0,social:5999999996}});
function sampleGenerator(){
 let seed=8;
 return max=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%max;};
}
test('continuous needs projector exactly matches fresh uncompleted slices, including threshold reversals',()=>{
 const rnd=sampleGenerator();
 for(let i=0;i<80;i++){
  const id=['sleep','work','study','train','social','rest','water','eat'][i%8];
  const descriptor=minuteActivities[id],from=100+rnd(3000);
  const state=encodeMinuteNeeds(Object.fromEntries(['energy','satiety','hydration','hygiene','health','stress'].map(k=>[k,rnd(101)])));
  const before=structuredClone(state),project=createContinuousNeedsProjection(state,id,descriptor);
  for(const n of [0,1,2,9,10,15,60,480,10080,1,0]){
   const expected=advanceMinuteNeeds(state,{id,from,to:from+n,elapsed:n,completed:false},descriptor);
   assert.deepEqual(project(n),expected);
   assert.equal(JSON.stringify(project(n)),JSON.stringify(expected));
  }
  assert.deepEqual(state,before);
 }
});
test('projection owns its rates and anchor, returns detached copies, and validates offsets',()=>{
 const needs=encodeMinuteNeeds(),before=structuredClone(needs),descriptor={...minuteActivities.study};
 const reference=advanceMinuteNeeds(before,{id:'study',from:0,to:50,elapsed:50,completed:false},descriptor);
 const project=createContinuousNeedsProjection(needs,'study',descriptor);
 needs.energy=0;descriptor.energy=100;
 const a=project(50);assert.deepEqual(a,reference);a.health=0;
 assert.deepEqual(project(50),reference);
 for(const n of [-1,.5,10081,NaN])assert.throws(()=>project(n),/INVALID_NEED_SLICE/);
 assert.throws(()=>createContinuousNeedsProjection({},'study',descriptor),/INVALID_MINUTE_NEEDS/);
 assert.throws(()=>createContinuousNeedsProjection(before,'study',{energy:.001}),/INVALID_NEED_PRECISION/);
});
// Prior full-attention path, with the old per-query physiology calculations.
// Idle skills use the unchanged analytic recurrence; no tolerance here.
function referencePractice(state,needs,a,descriptor,from,to){
 const minutes=to-from,skill=descriptor.skill;
 const next=advanceReducedIdleLearning(state,minutes);
 next.skills[skill]=state.skills[skill];next.memory[skill]=state.memory[skill];next.idle[skill]=state.idle[skill];
 const quality=t=>learningQuality(readMinuteNeeds(t===from?needs:advanceMinuteNeeds(needs,
  {id:a.id,from,to:t,elapsed:t-from,completed:false},descriptor)));
 const metrics={blocks:0,exactPracticeMinutes:0,practicedMinutes:0};
 for(let t=from;t<to;){
  const n=Math.min(to-t,compactLearningRules.maxPracticeBlock-t%compactLearningRules.maxPracticeBlock);
  const x=quality(t),y=n===1?x:quality(t+n-1),q=(x+y)/2;
  next.skills[skill]=learn(next.skills[skill],q*(1+next.memory[skill]/200)*n/60);
  next.memory[skill]=Math.max(next.memory[skill],next.skills[skill]);next.idle[skill]=0;
  metrics.blocks++;metrics.practicedMinutes+=n;t+=n;
 }
 return {learning:next,metrics};
}
test('reused full practice projections retain bit-exact reduced learning and all metrics',()=>{
 const rnd=sampleGenerator();
 for(let i=0;i<90;i++){
  const state=seeded(),id=['study','train','social'][i%3],descriptor=minuteActivities[id];
  const from=100+rnd(20),n=1+rnd(480),a={id,start:100,end:from+n,practicePercent:100};
  const needs=encodeMinuteNeeds(Object.fromEntries(['energy','satiety','hydration','hygiene','health','stress'].map(k=>[k,rnd(101)])));
  const original=structuredClone({state,needs,a});
  assert.deepEqual(advanceReducedLearningSpan(state,needs,a,descriptor,from,from+n),
   referencePractice(state,needs,a,descriptor,from,from+n));
  assert.deepEqual({state,needs,a},original);
  const idle={...a,practicePercent:0};
  assert.deepEqual(advanceReducedLearningSpan(state,needs,idle,descriptor,from,from+n),
   {learning:advanceReducedIdleLearning(state,n),metrics:{blocks:0,exactPracticeMinutes:0,practicedMinutes:0}});
 }
});
