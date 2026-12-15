import test from 'node:test';
import assert from 'node:assert/strict';
import {auditSleepingDeferral,projectSleepingLease,auditRemoteDeferral,projectPaidLease} from '../scripts/audit-sleep-deferral.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
import {NEED_SCALE} from '../web/domain/minute-needs.mjs';
import {createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code);return r.state;};
const sleeper=(minute,duration)=>run(createMinuteGame({profile:'learning',walking:true,minute}),{type:'activity.start',id:'sleep',duration});
test('sleep lease is remote, exclusive and ends strictly before a completion or midnight',()=>{
 const s=sleeper(0,120),before=structuredClone(s);
 assert.equal(projectSleepingLease(s,1440),null);
 assert.deepEqual(projectSleepingLease(s,1440,{remote:true}),{from:0,end:105,deadline:120,activityStart:0,activityEnd:120,place:'home'});
 assert.equal(projectSleepingLease(s,30,{remote:true}),null);
 const late=sleeper(1395,90);
 assert.equal(projectSleepingLease(late,1500,{remote:true}).end,1425);
 const near=sleeper(1425,90);
 assert.equal(projectSleepingLease(near,1500,{remote:true}),null);
 assert.equal(projectSleepingLease({...s,food:{}},1440,{remote:true}),null);
 const rest=run(createMinuteGame({profile:'learning',walking:true}),{type:'activity.start',id:'rest',duration:120});
 assert.equal(projectSleepingLease(rest,1440,{remote:true}),null);
 assert.deepEqual(s,before);
});
test('real 100-NPC shadow sleep leases reconcile exact actor states without changing the canonical social world',()=>{
 const r=auditSleepingDeferral({npcs:100,social:true});
 assert.equal(r.observations,9600);
 assert.equal(r.leaseStarts,r.leaseCloses);
 assert.ok(r.leaseStarts>0&&r.potentialAvoidedCalls>0&&r.peakLeases>0);
 assert.equal(r.ordinaryActorCalls-r.hypotheticalActorCalls,r.potentialAvoidedCalls);
 assert.ok(r.potentialAvoidedFraction>0&&r.potentialAvoidedFraction<1);
 assert.equal(r.reloads,1);
 console.log('SLEEP_DEFERRAL_SHADOW '+JSON.stringify(r));
});

test('paid lease stops before hydration, midnight, completion and unsafe payroll',()=>{
 const s=run(createMinuteGame({profile:'learning',walking:true,minute:540,place:'work'}),
  {type:'activity.start',id:'work',duration:120,practicePercent:37});
 const opts={remote:true},before=structuredClone(s);
 assert.equal(projectPaidLease(s,1440),null);
 assert.deepEqual(projectPaidLease(s,1440,opts),{from:540,end:645,deadline:660,activityStart:540,activityEnd:660,place:'work'});
 const thirsty=structuredClone(s);thirsty.needs.hydration=30*NEED_SCALE+29*250;
 assert.equal(projectPaidLease(thirsty,1440,opts),null);
 thirsty.needs.hydration=30*NEED_SCALE+30*250;
 assert.equal(projectPaidLease(thirsty,1440,opts).end,570);
 const secondary=run(s,{type:'secondary.start',id:'water'});
 assert.equal(projectPaidLease(secondary,1440,opts),null);
 const late=run(createMinuteGame({profile:'learning',walking:true,minute:1395,place:'work'}),
  {type:'activity.start',id:'work',duration:90});
 assert.equal(projectPaidLease(late,1500,opts).end,1425);
 const rich=structuredClone(s);rich.moneyCents=(BigInt(maxMoneyCents)-1574n).toString();rich.payrollRemainder=59;
 assert.equal(projectPaidLease(rich,1440,opts),null);
 rich.moneyCents=(BigInt(maxMoneyCents)-1575n).toString();
 assert.equal(projectPaidLease(rich,1440,opts).end,645);
 assert.deepEqual(s,before);
});
test('mixed sleep and paid work leases reconcile complete real 100-NPC states and ordered payroll receipts',()=>{
 const r=auditRemoteDeferral({npcs:100,social:true});
 assert.equal(r.observations,9600);
 assert.equal(r.leaseStarts,r.leaseCloses);
 assert.equal(r.byActivity.sleep.potentialAvoidedCalls,759);
 assert.ok(r.byActivity.work.potentialAvoidedCalls>0&&r.byActivity.work.paidMinutes>0&&r.byActivity.work.receipts>0);
 assert.equal(r.byActivity.work.paidMinutes,r.byActivity.work.coveredActorMinutes);
 assert.ok(r.potentialAvoidedCalls>759);
 assert.equal(r.ordinaryActorCalls-r.hypotheticalActorCalls,r.potentialAvoidedCalls);
 console.log('REMOTE_DEFERRAL_SHADOW '+JSON.stringify(r));
});
