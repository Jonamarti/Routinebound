import test from 'node:test';
import assert from 'node:assert/strict';
import {createDynamicHybridDetailPolicy} from '../web/application/hybrid-dynamic-detail.mjs';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {detailedFixture} from '../scripts/compare-compact-routine.mjs';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {playerKnowledge} from '../web/domain/npc-identities.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
import {skillKeys} from '../web/domain/learning.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const actor=options=>({...createMinuteGame({profile:'learning',walking:true,...options}),automaticHydration:true});
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const routine=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const ledger=entries=>{
 const totals={};for(const e of entries)totals[e.reason]=(BigInt(totals[e.reason]??'0')+BigInt(e.deltaCents)).toString();return totals;
};
const withoutLearning=({skills,memory,idle,...rest})=>rest;
const planAt=(minute,{detailed=[],known=[],background=[]}={})=>({minute,lod0:['p'],lod1:detailed,lod2:known,lod3:background,lod4:[]});
function compare(report,state,expected,tolerance=0.5){
 assert.deepEqual(withoutLearning(state),withoutLearning(expected.state));
 assert.deepEqual(state.idle,expected.state.idle);
 for(const key of skillKeys){
  assert(Math.abs(state.skills[key]-expected.state.skills[key])<=tolerance);
  assert(Math.abs(state.memory[key]-expected.state.memory[key])<=tolerance);
 }
 assert.equal(report.elapsed,expected.elapsed);assert.equal(report.paid,expected.paid);
 assert.deepEqual(report.activityMinutes,expected.activityMinutes);assert.deepEqual(report.ledger,ledger(expected.receipts));
 assert.equal(report.walkedMeters,expected.travelMeters.walk);
 assert.equal(report.automaticWaterMinutes,expected.automaticWaterMinutes??0);
 assert.equal(report.agendaDecisions,expected.decisions.length);
}
test('overlapping causal dependencies promote immediately and only start demotion grace after the last expires',()=>{
 const policy=createDynamicHybridDetailPolicy(),initial=benchmarkWorld({npcs:10}),id=policy.reconcile(initial).lod3[0];
 assert(id);assert.equal(playerKnowledge(initial,id),null);
 const dependencies=[{key:'firm',id,until:20},{key:'visit',id,until:50}];
 const at=t=>t===0?initial:benchmarkAdvance(initial,t).state;
 let p=policy.reconcile(initial,{dependencies});
 assert(p.lod1.includes(id));assert.equal(p.nextDeadline,20);
 assert.deepEqual(p.transitions.find(x=>x.id===id),{id,from:3,to:1});
 p=policy.reconcile(at(20),{dependencies});assert(p.lod1.includes(id));assert.equal(p.nextDeadline,50);
 assert.deepEqual(p.dependencies[id],[dependencies[1]].map(({key,until})=>({key,until})));
 p=policy.reconcile(at(50),{dependencies});
 assert(p.lod1.includes(id));assert.equal(p.desired[id],3);
 assert.deepEqual(p.pending.find(x=>x.id===id),{id,target:3,since:50,deadline:110});
 assert.equal(p.nextDeadline,110);assert(policy.reconcile(at(109),{dependencies}).lod1.includes(id));
 p=policy.reconcile(at(110),{dependencies});assert(p.lod3.includes(id));
 assert.deepEqual(p.transitions.find(x=>x.id===id),{id,from:1,to:3});
 assert.equal(playerKnowledge(at(110),id),null);
});
test('local contact cancels an obsolete downgrade; known strangers retain knowledge after departure',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200,week});
 s=run(s,{type:'neighborhood.enable'}).state;
 const n=s.population.actors.n2;n.place='park';n.mobility.position={node:'park'};n.week=structuredClone(week);
 const policy=createDynamicHybridDetailPolicy();
 assert(policy.reconcile(s).lod1.includes('n2'));
 s=run(run(s,{type:'encounter.start',npcId:'n2',duration:5}).state,{type:'advance',minutes:5}).state;
 const known=playerKnowledge(s,'n2'),history=structuredClone(s.encounters.history);
 assert(known);
 const move=(state,destination)=>run(start(state,'travel',{destination}),{type:'advance',minutes:11}).state;
 s=move(s,'home');let p=policy.reconcile(s);
 assert(p.lod1.includes('n2'));assert.equal(p.desired.n2,2);
 const oldDeadline=p.pending.find(x=>x.id==='n2').deadline;
 s=move(s,'park');p=policy.reconcile(s);assert(p.lod1.includes('n2'));
 assert(!p.pending.some(x=>x.id==='n2'));
 s=move(s,'home');p=policy.reconcile(s);
 assert(p.pending.find(x=>x.id==='n2').deadline>oldDeadline);
 s=routine(s,60).state;p=policy.reconcile(s);
 assert(p.lod2.includes('n2'));assert.deepEqual(playerKnowledge(s,'n2'),known);
 assert.deepEqual(s.encounters.history,history);
});
test('policy validates monotonic observations and dependency tokens atomically; returned plans do not mutate it',()=>{
 const world=benchmarkWorld({npcs:10}),policy=createDynamicHybridDetailPolicy({detailGraceMinutes:0,knownGraceMinutes:0});
 assert.equal(policy.current(),null);
 const initial=policy.reconcile(world),id=initial.lod3[0],before=policy.current();
 initial.lod1.push(id);initial.reasons[id].push('mutated');assert.deepEqual(policy.current(),before);
 assert.throws(()=>policy.reconcile(world,{dependencies:[{key:'bad',id:'missing',until:null}]}),/INVALID_HYBRID_DEPENDENCY/);
 assert.throws(()=>policy.reconcile(world,{dependencies:[{key:'same',id,until:null},{key:'same',id,until:10}]}),/INVALID_HYBRID_DEPENDENCY/);
 assert.deepEqual(policy.current(),before);
 const later=benchmarkAdvance(world,15).state;
 const pinned=policy.reconcile(later,{dependencies:[{key:'indefinite',id,until:null}]});assert(pinned.lod1.includes(id));
 assert.throws(()=>policy.reconcile(world),/INVALID_HYBRID_OBSERVATION/);
 assert.deepEqual(policy.current(),pinned);
 const released=policy.reconcile(later);assert(released.lod3.includes(id));
 assert.equal(released.pending.length,0);
 assert.throws(()=>createDynamicHybridDetailPolicy({detailGraceMinutes:-1}),/INVALID_HYBRID_GRACE/);
});
test('mixed independent cohort applies real policy and advances detailed and compact individuals to one committed minute',()=>{
 const world=benchmarkWorld({npcs:100,studentJobs:true}),actors=detailedFixture(100),lab=createHybridTransitionLab({learningMode:'reduced'});
 for(const {id,state} of actors)lab.register(id,state);
 const policy=createDynamicHybridDetailPolicy(),requested=policy.reconcile(world),actual=lab.applyDetailPlan(requested);
 assert.deepEqual(actual.lod1,requested.lod1);assert.deepEqual(actual.lod3,requested.lod3);
 assert.equal(actual.blocked.length,0);assert.equal(actual.lod1.length,2);assert.equal(actual.lod3.length,98);
 const result=lab.advanceHybrid(1440);
 assert.equal(result.metrics.detailedCount,2);assert.equal(result.metrics.compactCount,98);
 assert.deepEqual(Object.keys(result.reports),actors.map(a=>a.id));
 assert.deepEqual(Object.keys(result.detailedReports),actual.lod1);
 for(const {id,state} of actors){
  const view=lab.view(id),wasDetailed=view.lod===1;
  const promoted=lab.promote(id),expected=routine(state,1440);
  compare(result.reports[id],promoted,expected,wasDetailed?0:0.5);
  assert(validateMinuteGame(promoted));
  if(wasDetailed){const {state:ignored,...report}=expected;assert.deepEqual(result.detailedReports[id],report);}
 }
 assert.equal(lab.size,100);
 console.log('HYBRID_MIXED_COHORT '+JSON.stringify({npcs:100,detailed:result.metrics.detailedCount,compact:result.metrics.compactCount,
  frontierDispatches:result.metrics.frontierDispatches,practiceBlocks:result.metrics.learning.blocks,scope:'independent synchronized cohort; no shared world/social matching'}));
});
test('a remote dependency promotes a current compact individual and grace permits later demotion without losing state',()=>{
 let world=benchmarkWorld({npcs:10}),actors=detailedFixture(10);
 const lab=createHybridTransitionLab({learningMode:'reduced'}),policy=createDynamicHybridDetailPolicy({detailGraceMinutes:15});
 for(const {id,state} of actors)lab.register(id,state);
 const initial=policy.reconcile(world),id=initial.lod3[0],source=actors.find(a=>a.id===id).state;
 lab.applyDetailPlan(initial);lab.advanceHybrid(15);world=benchmarkAdvance(world,15).state;
 const dependencies=[{key:'employer-event',id,until:30}];
 let applied=lab.applyDetailPlan(policy.reconcile(world,{dependencies}));
 assert(applied.lod1.includes(id));compare({elapsed:0,paid:0,activityMinutes:{},ledger:{},walkedMeters:0,automaticWaterMinutes:0,agendaDecisions:0},
  lab.view(id).actor,{state:routine(source,15).state,elapsed:0,paid:0,activityMinutes:{},receipts:[],travelMeters:{walk:0},decisions:[]});
 lab.advanceHybrid(30);world=benchmarkAdvance(world,15).state;
 applied=lab.applyDetailPlan(policy.reconcile(world,{dependencies}));assert(applied.lod1.includes(id));
 lab.advanceHybrid(45);world=benchmarkAdvance(world,15).state;
 applied=lab.applyDetailPlan(policy.reconcile(world,{dependencies}));assert(applied.lod3.includes(id));
 const observed=lab.promote(id),expected=routine(source,45).state;
 assert.deepEqual(withoutLearning(observed),withoutLearning(expected));assert.deepEqual(observed.idle,expected.idle);
 assert.equal(playerKnowledge(world,id),null);
});
test('policy application keeps pinned or unsupported residents detailed and rejects stale plans and partial mixed advancement',()=>{
 const lab=createHybridTransitionLab({learningMode:'reduced'}),sleep=start(actor(),'sleep',{duration:120});
 const rich=start(actor({place:'work'}),'work',{duration:60});rich.moneyCents=maxMoneyCents;
 const secondary=run(start(actor({place:'work'}),'work',{duration:60}),{type:'secondary.start',id:'water'}).state;
 lab.register('sleep',sleep);lab.register('rich',rich);lab.register('secondary',secondary);lab.pin('rich');
 const result=lab.applyDetailPlan(planAt(0,{background:['sleep','rich','secondary']}));
 assert.deepEqual(result.lod3,['sleep']);assert.deepEqual(result.lod1,['rich','secondary']);
 assert.deepEqual(result.blocked,[{id:'rich',requested:3,actual:1,reason:'pinned'},{id:'secondary',requested:3,actual:1,reason:'unsupported-detail'}]);
 const before=['sleep','rich','secondary'].map(id=>lab.view(id)),templates=lab.templateCount;
 assert.throws(()=>lab.applyDetailPlan(planAt(1,{background:['sleep','rich','secondary']})),/INVALID_HYBRID_DETAIL_BOUNDARY/);
 assert.throws(()=>lab.applyDetailPlan(planAt(0,{detailed:['sleep'],background:['sleep','rich','secondary']})),/INVALID_HYBRID_DETAIL_PLAN/);
 assert.throws(()=>lab.advanceHybrid(15),/HYBRID_DETAIL_ADVANCE_FAILED:rich:MONEY_OVERFLOW/);
 assert.deepEqual(['sleep','rich','secondary'].map(id=>lab.view(id)),before);
 assert.equal(lab.templateCount,templates);
});
