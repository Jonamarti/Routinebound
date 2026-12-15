// #38 M3a1: shadow audit only, no production import or lazy saved state.
// Measure the number of actor dispatches that could be deferred across
// existing social boundaries, starting with exclusive remote sleep.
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
function sleepingReport(report,elapsed){
 assert.equal(report.elapsed,elapsed);
 assert.deepEqual(report.activityMinutes,{sleep:elapsed});
 assert.equal(report.paid,0);assert.equal(report.practice,0);assert.equal(report.walkedMeters,0);
 assert.equal(report.automaticWaterMinutes??0,0);assert.equal(report.secondaryPractice??0,0);
 assert.deepEqual(report.secondaryMinutes??{},{});
 assert.deepEqual(report.decisions,[]);assert.deepEqual(report.receipts,[]);
}
export function auditSleepingDeferral({npcs=100,social=true,days=1}={}){
 assert([2,4,10,25,50,100].includes(npcs));
 assert(typeof social==='boolean'&&Number.isSafeInteger(days)&&days>=1&&days<=2);
 const interval=15,end=days*1440;
 const initial=benchmarkWorld({npcs,social,studentJobs:npcs>=25}),original=structuredClone(initial);
 let world=initial;
 const ids=activePopulationIds(initial.population),queue=new EventQueue(),leases=new Map();
 const stats={npcs,social,days,interval,observations:0,leaseStarts:0,leaseCloses:0,
  leaseSlices:0,batchedActorCalls:0,potentialAvoidedCalls:0,coveredActorMinutes:0,
  deadlineWakes:0,localWakes:0,singleSliceWakes:0,peakLeases:0,reloads:0};
 function close(id,now,reason){
  const lease=leases.get(id);assert(lease,'Missing sleep lease');
  const elapsed=now-lease.plan.from;
  assert(elapsed>0&&elapsed%interval===0&&elapsed===lease.slices*interval);
  assert(now<=lease.plan.end&&now<lease.plan.deadline);
  // Replay from the original detached actor, not from any later oracle
  // snapshot. Verify the complete materialized actor and ordered effects.
  const result=executeMinuteCommand(lease.anchor,{type:'advance',minutes:elapsed});
  assert(result.ok,result.code);assert.equal(result.elapsed,elapsed);
  assert.equal(result.completed,false);assert.equal(result.paid,0);assert.equal(result.practice,0);
  assert.deepEqual(result.activityMinutes,{sleep:elapsed});
  assert.deepEqual(result.receipts,[]);assert.deepEqual(result.decisions,[]);
  assert.equal(result.automaticWaterMinutes??0,0);
  assert.deepEqual(result.state,npcActor(world,id),'Materialized sleeper '+id+' at '+now);
  assert.deepEqual(lease.anchor,lease.original,'Anchor mutated');
  queue.cancel(id);leases.delete(id);
  stats.leaseCloses++;stats.batchedActorCalls++;stats.leaseSlices+=lease.slices;
  stats.potentialAvoidedCalls+=lease.slices-1;stats.coveredActorMinutes+=elapsed;
  stats[reason==='deadline'?'deadlineWakes':'localWakes']++;
  if(lease.slices===1)stats.singleSliceWakes++;
 }
 while(world.timeline.minute<end){
  const from=world.timeline.minute,remote=new Set(npcDetailPlan(world).lod1);
  // Wake local actors even if the intrinsic sleep deadline has not arrived.
  // This is an observation barrier, not a permission to skip perception.
  for(const id of [...leases.keys()])if(!remote.has(id))close(id,from,'local');
  while(queue.peek()&&queue.peek().minute<=from)close(queue.peek().key,from,'deadline');
  for(const id of ids){
   if(leases.has(id))continue;
   const actor=npcActor(world,id),plan=projectSleepingLease(actor,end,{remote:remote.has(id),interval});
   if(!plan)continue;
   const anchor=structuredClone(actor);
   leases.set(id,{plan,anchor,original:structuredClone(anchor),slices:0});
   queue.set(id,plan.end);
   stats.leaseStarts++;
  }
  stats.peakLeases=Math.max(stats.peakLeases,leases.size);
  assert.equal(queue.size,leases.size);
  const r=benchmarkAdvance(world,interval);
  stats.observations+=ids.length;
  for(const [id,lease] of leases){
   sleepingReport(r.npcReports[id],interval);
   const actor=npcActor(r.state,id),active=actor.timeline.activity;
   assert.equal(actor.place,lease.plan.place);assert.equal(active?.id,'sleep');
   assert.equal(active.start,lease.plan.activityStart);assert.equal(active.end,lease.plan.activityEnd);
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
 assert.deepEqual(world,benchmarkAdvance(initial,end).state);
 assert.deepEqual(initial,original);
 return {...stats,ordinaryActorCalls:stats.observations,
  hypotheticalActorCalls:stats.observations-stats.potentialAvoidedCalls,
  // Opportunity estimate only. All ordinary calls actually executed here.
  potentialAvoidedFraction:stats.potentialAvoidedCalls/stats.observations,
  scope:'remote exclusive sleep; canonical world still executes every slice'};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const options={};
 for(const arg of process.argv.slice(2)){
  const m=/^--(npcs|days|social)=(\d+|true|false)$/.exec(arg);
  assert(m,'Usage: audit-sleep-deferral.mjs [--npcs=100] [--days=1] [--social=true]');
  options[m[1]]=m[1]==='social'?(assert(['true','false'].includes(m[2])),m[2]==='true'):Number(m[2]);
 }
 console.log('SLEEP_DEFERRAL_SHADOW '+JSON.stringify(auditSleepingDeferral(options)));
}
