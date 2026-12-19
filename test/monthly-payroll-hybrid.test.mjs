import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {enableMonthlyPayrollContributionEvidence} from '../web/domain/monthly-payroll.mjs';

const due=31*1440; // 2030-02-01 00:00
const options={deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true,cacheOwnedValidation:true};
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const exec=(l,c)=>{const r=l.execute(c);assert(r.ok,r.code+': '+r.error);return r;};
const advance=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const move=(l,minutes)=>exec(l,{type:'routine.advance',minutes});
function fixture(minute,working=false){
 let s=createMinuteGame({profile:'basic',walking:true,population:true,minute,place:working?'work':'home',week:weekOf(working?'work':'sleep')});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const [id,n] of Object.entries(s.population.actors)){
  const works=working&&id==='m';
  n.place=works?'work':'home';n.mobility.position={node:n.place};
  n.week=weekOf(works?'work':'sleep');
 }
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 return run(s,{type:'payroll.monthly.enable'}).state;
}
function plan(l,lod){
 const s=l.snapshot(),ids=activePopulationIds(s.population);
 l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:lod===1?ids:[],lod2:lod===2?ids:[],lod3:lod===3?ids:[],lod4:[]});
}
function payrollFacts(s){
 const fact=a=>({cash:a.moneyCents,carry:a.payrollRemainder,payroll:a.monthlyPayroll,minute:a.timeline.minute});
 return {player:fact(s),npcs:Object.fromEntries(activePopulationIds(s.population).map(id=>[id,fact(npcActor(s,id))]))};
}
function compare(l,expected){
 assert.deepEqual(payrollFacts(l.snapshot()),payrollFacts(expected));
}
function resume(l){
 const raw=l.saveCanonical(),s=l.snapshot();
 assert.deepEqual(loadMinuteGame(raw),s);
 const next=loadHybridPlayerTransactionLab(raw,options);
 assert.deepEqual(next.snapshot(),s);
 return next;
}
test('paid NPC and Alex keep exact wages across real month-end, LOD and save continuation',()=>{
 const s=fixture(due-90,true),l=createHybridPlayerTransactionLab(s,options);
 plan(l,3);assert.equal(l.view('m').lod,3);
 let expected=advance(s,30).state;
 move(l,30);compare(l,expected);
 assert(BigInt(npcActor(expected,'m').monthlyPayroll.pendingCents)>0n);
 assert(BigInt(expected.monthlyPayroll.pendingCents)>0n);
 const restored=resume(l);
 plan(l,1);compare(l,expected);
 plan(l,2);assert.equal(l.view('m').lod,2);
 plan(restored,3);
 expected=advance(expected,60).state;
 const a=move(l,60);move(restored,60);
 compare(l,expected);compare(restored,expected);
 for(const id of activePopulationIds(expected.population)){
  const n=npcActor(expected,id);
  assert.equal(n.monthlyPayroll.pendingCents,'0');
  assert.equal(n.monthlyPayroll.lastReceipt.payMinute,due);
 }
 const n=npcActor(expected,'m');
 assert(BigInt(n.monthlyPayroll.lastReceipt.amountCents)>0n);
 assert.equal(a.populationAdvance.reports.m.payroll.paidCents,n.monthlyPayroll.lastReceipt.amountCents);
 expected=advance(expected,15).state;
 move(l,15);move(restored,15);
 compare(l,expected);compare(restored,expected);
 assert.equal(l.snapshot().monthlyPayroll.lastReceipt.payMinute,due);
});

test('quiet sleep materializes the payroll clock without skipping the monthly payment',()=>{
 const s=fixture(due-120),l=createHybridPlayerTransactionLab(s,options);
 plan(l,3);move(l,30);
 assert(l.inspectRepresentations().residents.some(e=>e.sleepLease),'fixture must exercise deferred sleep');
 let expected=advance(s,30).state;compare(l,expected);
 const before=l.inspectRepresentations();const restored=resume(l);
 assert.deepEqual(l.inspectRepresentations(),before);
 plan(restored,3);
 expected=advance(expected,90).state;
 move(l,90);move(restored,90);compare(l,expected);compare(restored,expected);
 for(const id of activePopulationIds(expected.population)){
  const n=npcActor(l.snapshot(),id);
  assert.equal(n.monthlyPayroll.throughMinute,due);
  assert.equal(n.monthlyPayroll.lastReceipt.payMinute,due);
  assert.equal(n.monthlyPayroll.lastReceipt.amountCents,'0');
 }
});

test('a late hybrid failure restores wages, receipts, clock and representation atomically',()=>{
 const s=fixture(due-30,true),l=createHybridPlayerTransactionLab(s,options);
 plan(l,3);
 const before=l.snapshot(),registry=l.inspectRepresentations(),social=l.socialView();
 assert.throws(()=>l.execute({type:'routine.advance',minutes:30},{failBeforeCommit:true}),/HYBRID_TEST_PRECOMMIT_FAILURE/);
 assert.deepEqual(l.snapshot(),before);assert.deepEqual(l.inspectRepresentations(),registry);
 assert.deepEqual(l.socialView(),social);
 const expected=advance(s,30).state;
 move(l,30);compare(l,expected);
 assert.equal(l.snapshot().monthlyPayroll.lastReceipt.payMinute,due);
});


test('opt-in work evidence agrees with compact execution and after save at an unpaid break',()=>{
 const s=fixture(due-90,true);
 for(const a of [s,...Object.values(s.population.actors)])
  a.monthlyPayroll=enableMonthlyPayrollContributionEvidence(a.monthlyPayroll);
 const l=createHybridPlayerTransactionLab(s,options);plan(l,3);
 assert.equal(l.view('m').lod,3);
 let expected=advance(s,30).state;
 move(l,30);compare(l,expected);
 assert.equal(expected.monthlyPayroll.contributionEvidence.settled,null);
 const commands=[
  ...(expected.timeline.activity?[{type:'activity.cancel'}]:[]),{type:'activity.start',id:'rest',duration:10},{type:'advance',minutes:10}];
 for(const c of commands){expected=run(expected,c).state;exec(l,c);compare(l,expected);}
 const restored=resume(l);plan(restored,3);
 const finalCommands=[{type:'activity.start',id:'work',duration:50},{type:'advance',minutes:50}];
 for(const c of finalCommands){
  expected=run(expected,c).state;exec(l,c);exec(restored,c);compare(l,expected);compare(restored,expected);
 }
 assert.deepEqual(expected.monthlyPayroll.contributionEvidence.settled.spans,
  [{from:due-90,to:due-60},{from:due-50,to:due}]);
 assert.deepEqual(npcActor(expected,'m').monthlyPayroll.contributionEvidence.settled.spans,[{from:due-90,to:due}]);
 assert.equal(expected.monthlyPayroll.contributionEvidence.settled.payMinute,due);
});
