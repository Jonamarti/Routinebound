import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceReducedIdleLearning,advanceReducedLearningSpan} from '../web/domain/compact-learning.mjs';
import {advanceIdleLearningMinutes,advanceLearningMinute,skillKeys,validateMinuteLearning} from '../web/domain/learning.mjs';
import {advanceMinuteNeeds,encodeMinuteNeeds,readMinuteNeeds} from '../web/domain/minute-needs.mjs';
import {learningQuality} from '../web/domain/needs.mjs';
import {minuteAttention} from '../web/domain/secondary-actions.mjs';
import {minuteActivities,createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {calibrateCompactLearning} from '../scripts/calibrate-compact-learning.mjs';
const seed=()=>({skills:{coding:45,judo:0,social:90},memory:{coding:80,judo:15,social:95},idle:{coding:4319,judo:0,social:6_000_000_000-4}});
const near=(a,b,tolerance)=>{
 assert.deepEqual(a.idle,b.idle);
 for(const field of ['skills','memory'])for(const k of skillKeys)
  assert(Math.abs(a[field][k]-b[field][k])<=tolerance,field+' '+k+': '+a[field][k]+' vs '+b[field][k]);
 assert(validateMinuteLearning(a));
};
function oracle(s,needs,a,from,to){
 let next=s,physiology=needs;const descriptor=minuteActivities[a.id];
 for(let t=from;t<to;t++){
  const practice=minuteAttention(a,t).primary,skill=practice?descriptor.skill??null:null;
  next=advanceLearningMinute(next,skill,skill?learningQuality(readMinuteNeeds(physiology)):0);
  physiology=advanceMinuteNeeds(physiology,{id:a.id,from:t,to:t+1,elapsed:1,completed:t+1===a.end},descriptor);
 }
 return next;
}
test('reduced idle decay integrates the minute rates, floor and saturated idle counter without losing memory',()=>{
 const s=seed(),before=structuredClone(s);
 for(const n of [0,1,2,10,60,1440,10080]){
  const a=advanceReducedIdleLearning(s,n),b=advanceIdleLearningMinutes(s,n);
  near(a,b,1e-8);assert.deepEqual(a.memory,s.memory);
  const split=Math.floor(n/2);near(advanceReducedIdleLearning(advanceReducedIdleLearning(s,split),n-split),a,1e-10);
 }
 assert.deepEqual(s,before);
 assert.throws(()=>advanceReducedIdleLearning(s,10081),/INVALID_REDUCED_LEARNING_SPAN/);
});
test('reduced full-attention learning samples actual pre-minute needs and stays within a local empirical error budget',()=>{
 let random=7;const rnd=max=>{random=(Math.imul(random,1664525)+1013904223)>>>0;return random%max;};
 let maxError=0;
 for(let i=0;i<90;i++){
  const s=seed(),id=['study','train','social'][i%3],skill=minuteActivities[id].skill;
  for(const k of skillKeys){s.skills[k]=rnd(10001)/100;s.memory[k]=Math.min(100,s.skills[k]+rnd(4001)/100);s.idle[k]=rnd(12000);}
  const needs=encodeMinuteNeeds({energy:rnd(101),satiety:rnd(101),hydration:rnd(101),hygiene:rnd(101),health:rnd(101),stress:rnd(101)});
  const from=100+rnd(23),n=1+rnd(180),a={id,start:100,end:from+n,practicePercent:100};
  const r=advanceReducedLearningSpan(s,needs,a,minuteActivities[id],from,from+n);
  const exact=oracle(s,needs,a,from,from+n);
  near(r.learning,exact,0.08);assert.equal(r.metrics.practicedMinutes,n);assert.equal(r.metrics.exactPracticeMinutes,0);
  assert(r.metrics.blocks<=Math.ceil(n/10)+1);assert(r.learning.skills[skill]>=s.skills[skill]);
  maxError=Math.max(maxError,Math.abs(r.learning.skills[skill]-exact.skills[skill]));
  const split=from+Math.floor(n/2);
  const left=advanceReducedLearningSpan(s,needs,a,minuteActivities[id],from,split);
  const prefix=advanceMinuteNeeds(needs,{id,from,to:split,elapsed:split-from,completed:false},minuteActivities[id]);
  const right=advanceReducedLearningSpan(left.learning,prefix,a,minuteActivities[id],split,from+n);
  near(right.learning,r.learning,0.08);
 }
 console.log('HYBRID_LEARNING_LOCAL '+JSON.stringify({cases:90,maxSkillError:maxError,budget:0.08}));
});
test('sparse attention uses exact practice positions, while zero attention or work cannot fabricate skill gain',()=>{
 const s=seed(),needs=encodeMinuteNeeds();
 for(const p of [1,37,99]){
  const a={id:'study',start:100,end:187,practicePercent:p};
  const r=advanceReducedLearningSpan(s,needs,a,minuteActivities.study,117,187);
  assert.deepEqual(r.learning,oracle(s,needs,a,117,187));
  assert.equal(r.metrics.practicedMinutes,Math.floor(87*p/100)-Math.floor(17*p/100));
  assert.equal(r.metrics.exactPracticeMinutes,70);
 }
 for(const a of [{id:'study',start:0,end:60,practicePercent:0},{id:'work',start:0,end:60,practicePercent:100}]){
  const r=advanceReducedLearningSpan(s,needs,a,minuteActivities[a.id],0,60);
  near(r.learning,advanceIdleLearningMinutes(s,60),1e-8);assert.equal(r.metrics.practicedMinutes,0);
 }
});
test('reduced transition mode preserves real practice at promotion and does not change frozen profiles',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('study')),lab=createHybridTransitionLab({learningMode:'reduced'});
 const s={...createMinuteGame({profile:'learning',walking:true,place:'school',minute:540,week}),...seed(),automaticHydration:true};
 const basic={...structuredClone(s),modules:{learning:false,events:false}};
 lab.register('learner',s);lab.register('basic',basic);lab.demote('learner');lab.demote('basic');
 const out=lab.advanceCompact(600),p=lab.pin('learner'),b=lab.promote('basic');
 const exact=executeMinuteCommand(s,{type:'routine.advance',minutes:60});
 assert(exact.ok,exact.code);near(p,exact.state,0.08);
 assert(p.skills.coding>s.skills.coding);assert.equal(out.metrics.learning.practicedMinutes,60);
 assert.deepEqual(b,executeMinuteCommand(basic,{type:'routine.advance',minutes:60}).state);
 assert.equal(p.moneyCents,exact.state.moneyCents);assert.deepEqual(p.needs,exact.state.needs);
 assert.throws(()=>lab.demote('learner'),/HYBRID_DEMOTION_BLOCKED/);
});
test('reduced learning calibration preserves all nonlearning fields over independent promoted daily checkpoints',()=>{
 const r=calibrateCompactLearning({npcs:10,days:2});
 assert(r.accepted,JSON.stringify(r));assert.equal(r.samples,60);
 assert.equal(r.idleMismatches,0);assert(r.blocks>0&&r.practicedMinutes>0);
 assert(r.maxSkillError<=r.budget.skill);assert(r.maxMemoryError<=r.budget.memory);
 assert.match(r.traceFingerprint,/^[a-f0-9]{64}$/);
});
