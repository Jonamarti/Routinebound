// #38 M3a1: shadow audit only, no production import or lazy saved state.
// Measure the number of actor dispatches that could be deferred across
// existing social boundaries, for exclusive remote sleep and protected work.
// The ordinary world remains the oracle, including every public observer.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {benchmarkWorld,benchmarkAdvance} from './benchmark-minute.mjs';
import {executeMinuteCommand,minuteActivities,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {npcActor,activePopulationIds} from '../web/application/minute-population.mjs';
import {npcDetailPlan} from '../web/application/npc-detail.mjs';
import {projectNpcFrontier} from '../web/application/actor-frontier-index.mjs';
import {EventQueue} from '../web/application/event-queue.mjs';
import {validMinute} from '../web/domain/clock.mjs';
import {maxMoneyCents,validMoney} from '../web/domain/economy.mjs';

// A lease ends on an observation boundary strictly BEFORE its exact
// activity/day deadline. Leave that final interval to the ordinary engine;
// never assume it can cross a completion, midnight debit or replan.
// Sleep is not a valid primary/secondary conversation or hydration action.
export function projectSleepingLease(actor,until,{remote=false,interval=15,catalog=minuteActivities}={}){
 const from=actor.timeline.minute,active=actor.timeline.activity;
 assert(validMinute(from)&&validMinute(until)&&until>=from);
 assert(Number.isSafeInteger(interval)&&interval>0&&interval<=60);
 if(!remote||from===until||actor.food!==null||actor.event||actor.place===null||
  active?.id!=='sleep'||active.secondary||active.practicePercent!==0)return null;
 const frontier=projectNpcFrontier(actor,until,catalog,{remote:true,automaticHydration:true});
 if(frontier?.mode!=='exact'||frontier.kind!=='idle')return null;
 const steps=Math.floor((frontier.minute-from-1)/interval),end=from+steps*interval;
 if(steps<2)return null;
 return Object.freeze({from,end,deadline:frontier.minute,activityStart:active.start,activityEnd:active.end,place:actor.place});
}
// Work cannot join an autonomous leisure session. Local/priority changes
// still wake it before a possible player secondary conversation. Do not
// lease through an automatic drink or an overflow, even in this audit.
export function projectPaidLease(actor,until,{remote=false,interval=15,catalog=minuteActivities}={}){
 const from=actor.timeline.minute,active=actor.timeline.activity;
 assert(validMinute(from)&&validMinute(until)&&until>=from);
 assert(Number.isSafeInteger(interval)&&interval>0&&interval<=60);
 if(!remote||from===until||actor.food!==null||actor.event||actor.place===null||
  active?.id!=='work'||active.secondary)return null;
 const frontier=projectNpcFrontier(actor,until,catalog,{remote:true,automaticHydration:true});
 if(frontier?.mode!=='exact'||frontier.kind!=='paid')return null;
 const steps=Math.floor((frontier.minute-from-1)/interval),end=from+steps*interval;
 if(steps<2)return null;
 const wage=catalog.work?.incomeCents;
 if(!validMoney(wage)||BigInt(wage)<=0n||!validMoney(actor.moneyCents)||
  !Number.isInteger(actor.payrollRemainder)||actor.payrollRemainder<0||actor.payrollRemainder>=60)return null;
 const credit=(BigInt(wage)*BigInt(end-from)+BigInt(actor.payrollRemainder))/60n;
 // Positive wage accrual is monotone. Proving the upper bound at the
 // last lease minute also proves no earlier credit can overflow. No
 // housing debit, cost or completion is allowed inside the lease.
 if(credit>BigInt(maxMoneyCents)||BigInt(actor.moneyCents)+credit>BigInt(maxMoneyCents))return null;
 return Object.freeze({from,end,deadline:frontier.minute,activityStart:active.start,activityEnd:active.end,place:actor.place});
}
function expectedPractice(lease,from,elapsed){
 const offset=from-lease.plan.activityStart,p=lease.anchor.timeline.activity.practicePercent;
 return Math.floor((offset+elapsed)*p/100)-Math.floor(offset*p/100);
}
function leasedReport(report,lease,from,elapsed){
 assert.equal(report.elapsed,elapsed);
 assert.deepEqual(report.activityMinutes,{[lease.kind]:elapsed});
 assert.equal(report.paid,lease.kind==='work'?elapsed:0);
 assert.equal(report.practice,expectedPractice(lease,from,elapsed));assert.equal(report.walkedMeters,0);
 assert.equal(report.automaticWaterMinutes??0,0);assert.equal(report.secondaryPractice??0,0);
 assert.deepEqual(report.secondaryMinutes??{},{});
 assert.deepEqual(report.decisions,[]);
 if(lease.kind==='sleep')assert.deepEqual(report.receipts,[]);
 else assert(report.receipts.every(e=>e.reason==='activity.income'&&e.target==='work'&&BigInt(e.deltaCents)>0n));
}
export function auditSleepingDeferral(options={}){
 return auditRemoteDeferral({...options,kinds:['sleep']});
}
export function auditRemoteDeferral({npcs=100,social=true,days=1,kinds=['sleep','work']}={}){
 assert([2,4,10,25,50,100].includes(npcs));
 assert(typeof social==='boolean'&&Number.isSafeInteger(days)&&days>=1&&days<=2);
 assert(Array.isArray(kinds)&&kinds.length>0&&new Set(kinds).size===kinds.length&&kinds.every(k=>['sleep','work'].includes(k)));
 const interval=15,end=days*1440;
 const initial=benchmarkWorld({npcs,social,studentJobs:npcs>=25}),original=structuredClone(initial);
 let world=initial;
 const ids=activePopulationIds(initial.population),queue=new EventQueue(),leases=new Map();
 const stats={npcs,social,days,interval,observations:0,leaseStarts:0,leaseCloses:0,
  leaseSlices:0,batchedActorCalls:0,potentialAvoidedCalls:0,coveredActorMinutes:0,
  deadlineWakes:0,localWakes:0,singleSliceWakes:0,peakLeases:0,reloads:0,
  byActivity:Object.fromEntries(kinds.map(kind=>[kind,{leaseStarts:0,leaseCloses:0,leaseSlices:0,potentialAvoidedCalls:0,coveredActorMinutes:0,receipts:0,paidMinutes:0,practiceMinutes:0}]))};
 function close(id,now,reason){
  const lease=leases.get(id);assert(lease,'Missing actor lease');
  const elapsed=now-lease.plan.from;
  assert(elapsed>0&&elapsed%interval===0&&elapsed===lease.slices*interval);
  assert(now<=lease.plan.end&&now<lease.plan.deadline);
  // Replay from the original detached actor, not from any later oracle
  // snapshot. Verify the complete materialized actor and ordered effects.
  const result=executeMinuteCommand(lease.anchor,{type:'advance',minutes:elapsed});
  assert(result.ok,result.code);assert.equal(result.elapsed,elapsed);
  assert.equal(result.completed,false);
  leasedReport({...result,walkedMeters:result.travelMeters.walk},lease,lease.plan.from,elapsed);
  assert.deepEqual(result.receipts,lease.receipts,'Ordered receipts for '+id);
  assert.equal(result.paid,lease.paid);assert.equal(result.practice,lease.practice);
  assert.deepEqual(result.state,npcActor(world,id),'Materialized '+lease.kind+' '+id+' at '+now);
  assert.deepEqual(lease.anchor,lease.original,'Anchor mutated');
  queue.cancel(id);leases.delete(id);
  stats.leaseCloses++;stats.batchedActorCalls++;stats.leaseSlices+=lease.slices;
  stats.potentialAvoidedCalls+=lease.slices-1;stats.coveredActorMinutes+=elapsed;
  stats[reason==='deadline'?'deadlineWakes':'localWakes']++;
  if(lease.slices===1)stats.singleSliceWakes++;
  const activity=stats.byActivity[lease.kind];
  activity.leaseCloses++;activity.leaseSlices+=lease.slices;
  activity.potentialAvoidedCalls+=lease.slices-1;activity.coveredActorMinutes+=elapsed;
  activity.receipts+=lease.receipts.length;activity.paidMinutes+=lease.paid;activity.practiceMinutes+=lease.practice;
 }
 while(world.timeline.minute<end){
  const from=world.timeline.minute,remote=new Set(npcDetailPlan(world).lod1);
  // Wake local actors even if the intrinsic sleep deadline has not arrived.
  // This is an observation barrier, not a permission to skip perception.
  for(const id of [...leases.keys()])if(!remote.has(id))close(id,from,'local');
  while(queue.peek()&&queue.peek().minute<=from)close(queue.peek().key,from,'deadline');
  for(const id of ids){
   if(leases.has(id))continue;
   const actor=npcActor(world,id),kind=actor.timeline.activity?.id;
   if(!kinds.includes(kind))continue;
   const project=kind==='sleep'?projectSleepingLease:projectPaidLease;
   const plan=project(actor,end,{remote:remote.has(id),interval});
   if(!plan)continue;
   const anchor=structuredClone(actor);
   leases.set(id,{plan,kind,anchor,original:structuredClone(anchor),slices:0,receipts:[],paid:0,practice:0});
   queue.set(id,plan.end);
   stats.leaseStarts++;stats.byActivity[kind].leaseStarts++;
  }
  stats.peakLeases=Math.max(stats.peakLeases,leases.size);
  assert.equal(queue.size,leases.size);
  const r=benchmarkAdvance(world,interval);
  stats.observations+=ids.length;
  for(const [id,lease] of leases){
   const report=r.npcReports[id];
   leasedReport(report,lease,from,interval);
   lease.receipts.push(...report.receipts);lease.paid+=report.paid;lease.practice+=report.practice;
   const actor=npcActor(r.state,id),active=actor.timeline.activity;
   assert.equal(actor.place,lease.plan.place);assert.equal(active?.id,lease.kind);
   assert.equal(active.start,lease.plan.activityStart);assert.equal(active.end,lease.plan.activityEnd);
   assert.equal(active.practicePercent,lease.anchor.timeline.activity.practicePercent);assert.equal(active.secondary,undefined);
   assert.equal(actor.timeline.minute,from+interval);
   lease.slices++;
  }
  world=r.state;
  if(world.timeline.minute===720||world.timeline.minute===2160){
   const loaded=loadMinuteGame(JSON.stringify(world));assert.deepEqual(loaded,world);world=loaded;stats.reloads++;
  }
 }
 // The strict lease endpoint is before the command/day end. No lease can
 // remain at a published final boundary; do not silently discard one.
 assert.equal(queue.size,0);assert.equal(leases.size,0);
 assert.equal(stats.leaseStarts,stats.leaseCloses);
 assert.equal(stats.leaseSlices,stats.batchedActorCalls+stats.potentialAvoidedCalls);
 assert.equal(stats.coveredActorMinutes,stats.leaseSlices*interval);
 for(const a of Object.values(stats.byActivity)){
  assert.equal(a.leaseStarts,a.leaseCloses);
  assert.equal(a.leaseSlices,a.leaseCloses+a.potentialAvoidedCalls);
  assert.equal(a.coveredActorMinutes,a.leaseSlices*interval);
 }
 assert.equal(Object.values(stats.byActivity).reduce((n,a)=>n+a.potentialAvoidedCalls,0),stats.potentialAvoidedCalls);
 assert.deepEqual(world,benchmarkAdvance(initial,end).state);
 assert.deepEqual(initial,original);
 return {...stats,ordinaryActorCalls:stats.observations,
  hypotheticalActorCalls:stats.observations-stats.potentialAvoidedCalls,
  // Opportunity estimate only. All ordinary calls actually executed here.
  potentialAvoidedFraction:stats.potentialAvoidedCalls/stats.observations,
  scope:'remote '+kinds.join('+')+'; canonical world still executes every slice'};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const options={};
 for(const arg of process.argv.slice(2)){
  const m=/^--(npcs|days|social|kinds)=(\d+|true|false|sleep|work|sleep,work)$/.exec(arg);
  assert(m,'Usage: audit-sleep-deferral.mjs [--npcs=100] [--days=1] [--social=true] [--kinds=sleep,work]');
  options[m[1]]=m[1]==='social'?(assert(['true','false'].includes(m[2])),m[2]==='true'):
   m[1]==='kinds'?m[2].split(','):Number(m[2]);
 }
 console.log('REMOTE_DEFERRAL_SHADOW '+JSON.stringify(auditRemoteDeferral(options)));
}
