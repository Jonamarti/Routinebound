import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridEventCalendar,hybridPhase,hybridUrgency} from '../web/application/hybrid-event-calendar.mjs';
import {hybridDetailPlan} from '../web/application/hybrid-detail-policy.mjs';
import {createCompactNpcInterval,projectCompactNpc,createCompactNpcCalendar} from '../web/application/compact-npc-interval.mjs';
import {createMinuteGame,executeMinuteCommand,minuteActivities,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {playerKnowledge} from '../web/domain/npc-identities.mjs';
import {NEED_SCALE} from '../web/domain/minute-needs.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const start=(s,id,duration,practicePercent=0)=>run(s,{type:'activity.start',id,duration,practicePercent}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const schedule=(c,key,minute,phase=hybridPhase.decide,urgency=hybridUrgency.normal)=>c.schedule({key,minute,phase,urgency,actorId:key,kind:'test'});
function compareRetained(p,actor,paidMinutes){
 assert.equal(p.minute,actor.timeline.minute);
 assert.equal(p.place,actor.place);assert.deepEqual(p.activity,actor.timeline.activity);
 assert.deepEqual(p.needs,actor.needs);assert.equal(p.moneyCents,actor.moneyCents);
 assert.equal(p.payrollRemainder,actor.payrollRemainder);assert.equal(p.paidMinutes,paidMinutes);
}
test('hybrid calendar orders time before urgency and causally orders simultaneous settlement, interruption and decisions',()=>{
 const c=createHybridEventCalendar(0);
 schedule(c,'later-urgent',360,hybridPhase.interrupt,hybridUrgency.high);
 schedule(c,'observe',157,hybridPhase.observe);
 schedule(c,'b',157,hybridPhase.interrupt,hybridUrgency.high);
 schedule(c,'a',157,hybridPhase.interrupt,hybridUrgency.high);
 schedule(c,'settle',157,hybridPhase.settle,hybridUrgency.low);
 schedule(c,'normal',157,hybridPhase.interrupt);
 assert.equal(c.takeNext(156),null);assert.equal(c.minute,156);
 assert.equal(c.takeNext(360).key,'settle');
 assert.equal(c.takeNext(360).key,'a');
 assert.throws(()=>schedule(c,'earlier',157,hybridPhase.settle),/HYBRID_EVENT_CAUSAL_ORDER/);
 assert.equal(c.takeNext(360).key,'b');
 assert.equal(c.takeNext(360).key,'normal');
 assert.equal(c.takeNext(360).key,'observe');
 assert.equal(c.takeNext(360).key,'later-urgent');
 assert.equal(c.size,0);assert.equal(c.minute,360);
 assert.throws(()=>schedule(c,'past',359),/INVALID_HYBRID_EVENT/);
});
test('hybrid event replacement and cancellation do not accumulate obsolete wakeups',()=>{
 const c=createHybridEventCalendar(0);
 schedule(c,'elena:wake',360);schedule(c,'elena:wake',157,hybridPhase.interrupt,hybridUrgency.high);
 schedule(c,'other',80);assert.equal(c.cancel('other'),true);assert.equal(c.cancel('other'),false);
 assert.equal(c.size,1);assert.equal(c.peek().minute,157);
 assert.equal(c.takeNext(360).minute,157);
 assert.equal(c.takeNext(360),null);assert.equal(c.minute,360);
 assert.equal(c.snapshot().length,0);
});
test('hybrid LOD policy partitions real residents, preserves close bonds and allows explicit causal pins without disclosing identity',()=>{
 const world=benchmarkWorld({npcs:100,social:true,studentJobs:true}),before=structuredClone(world);
 const plan=hybridDetailPlan(world),ids=activePopulationIds(world.population);
 assert.deepEqual(plan.lod0,['p']);assert.equal(plan.lod4.length,0);
 assert.equal(new Set([...plan.lod1,...plan.lod2,...plan.lod3]).size,100);
 assert.deepEqual([...plan.lod1,...plan.lod2,...plan.lod3].sort(),[...ids].sort());
 assert(plan.lod1.includes('m')&&plan.lod1.includes('f'));assert(plan.lod3.length>0);
 const id=plan.lod3[0],pinned=hybridDetailPlan(world,{dependencyIds:[id]});
 assert(pinned.lod1.includes(id));assert(!pinned.lod3.includes(id));
 assert.equal(playerKnowledge(world,id),null);assert.deepEqual(world,before);
 assert.deepEqual(hybridDetailPlan(loadMinuteGame(JSON.stringify(world))),plan);
 assert.throws(()=>hybridDetailPlan(world,{dependencyIds:['missing']}),/INVALID_HYBRID_DEPENDENCY/);
 console.log('HYBRID_DETAIL_POLICY '+JSON.stringify({npcs:100,lod1:plan.lod1.length,lod2:plan.lod2.length,lod3:plan.lod3.length}));
});
test('a discovered stranger can leave local detail but retains knowledge and interaction history',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));
 let world=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200,week});
 world=run(world,{type:'neighborhood.enable'}).state;
 const npc=world.population.actors.n2;npc.place='park';npc.mobility.position={node:'park'};npc.week=structuredClone(week);
 assert(hybridDetailPlan(world).lod1.includes('n2'));assert.equal(playerKnowledge(world,'n2'),null);
 world=advance(run(world,{type:'encounter.start',npcId:'n2',duration:5}).state,5).state;
 const known=playerKnowledge(world,'n2'),history=structuredClone(world.encounters.history);
 world=advance(run(world,{type:'activity.start',id:'travel',destination:'home'}).state,11).state;
 assert(hybridDetailPlan(world).lod2.includes('n2'));assert.deepEqual(playerKnowledge(world,'n2'),known);
 assert.deepEqual(world.encounters.history,history);
});
test('an earlier interruption materializes a six-hour sleeper at minute 157 and removes the obsolete wakeup',()=>{
 const s=start(createMinuteGame({profile:'learning',walking:true}), 'sleep',360),before=structuredClone(s);
 const compact=createCompactNpcInterval('elena',s,720,minuteActivities),c=createCompactNpcCalendar(0);
 assert.equal(compact.deadline,360);c.register(compact);
 assert.equal(c.takeNext(100),null);assert.equal(c.size,1);
 c.interrupt('elena',157);assert.equal(c.peek().minute,157);
 const r=c.takeNext(360),exact=advance(s,157);
 assert.equal(r.event.kind,'interrupt');compareRetained(r.projection,exact.state,0);
 assert.deepEqual(r.resumeCandidate,{activityId:'sleep',originalEnd:360,remainingMinutes:203});
 assert.equal(c.size,0);assert.equal(c.takeNext(360),null);
 assert.deepEqual(s,before);
});
test('compact work retains exact cents, carry and needs at the hydration frontier; unsupported actions and overflow remain detailed',()=>{
 let s=start(createMinuteGame({profile:'learning',walking:true,minute:540,place:'work'}),'work',120,37);
 s=run(s,{type:'hydration.configure',enabled:true}).state;s.needs.hydration=30*NEED_SCALE+2500;s.payrollRemainder=17;
 const a=createCompactNpcInterval('worker',s,720,minuteActivities,{automaticHydration:true});
 assert.equal(a.deadline,551);assert.deepEqual(a.reasons,['hydration.recheck']);
 for(const minute of [540,541,550,551]){
  const p=projectCompactNpc(a,minute),r=minute===540?{state:s,paid:0}:advance(s,minute-540);
  compareRetained(p,r.state,r.paid);
 }
 assert.throws(()=>projectCompactNpc(a,552),/INVALID_COMPACT_PROJECTION/);
 const secondary=run(s,{type:'secondary.start',id:'water'}).state;
 assert.equal(createCompactNpcInterval('worker',secondary,720,minuteActivities),null);
 const rich=structuredClone(s);rich.moneyCents=maxMoneyCents;
 assert.equal(createCompactNpcInterval('worker',rich,720,minuteActivities),null);
 const travel=run(createMinuteGame({profile:'learning',walking:true}),{type:'activity.start',id:'travel',destination:'work'}).state;
 assert.equal(createCompactNpcInterval('walking',travel,720,minuteActivities),null);
});
test('compact sleep stops at midnight and charges housing once, then handles completion exactly on a separate interval',()=>{
 const s=start(createMinuteGame({profile:'learning',walking:true,minute:1395}),'sleep',90);
 const a=createCompactNpcInterval('sleeper',s,1500,minuteActivities);
 assert.equal(a.deadline,1440);const r=advance(s,45);
 compareRetained(projectCompactNpc(a,1440),r.state,0);
 assert.equal(BigInt(s.moneyCents)-BigInt(r.state.moneyCents),1200n);
 const b=createCompactNpcInterval('sleeper',r.state,1500,minuteActivities);
 assert.equal(b.deadline,1485);
 compareRetained(projectCompactNpc(b,1485),advance(r.state,45).state,0);
});
test('real 100-NPC cohort supplies compact intervals dispatched once at frontiers rather than at every observation',()=>{
 const initial=benchmarkWorld({npcs:100,social:true,studentJobs:true}),world=benchmarkAdvance(initial,15).state;
 const plan=hybridDetailPlan(world),calendar=createCompactNpcCalendar(15),anchors=new Map();
 for(const id of plan.lod3){
  const actor=npcActor(world,id),interval=createCompactNpcInterval(id,actor,60,minuteActivities,{automaticHydration:true});
  if(!interval||interval.anchor.activity.id!=='sleep'||interval.deadline!==60)continue;
  calendar.register(interval);anchors.set(id,actor);
 }
 assert(anchors.size>0);const count=anchors.size;
 assert.equal(calendar.takeNext(30),null);assert.equal(calendar.takeNext(45),null);assert.equal(calendar.size,count);
 let dispatched=0;
 for(let r=calendar.takeNext(60);r;r=calendar.takeNext(60)){
  const actor=anchors.get(r.event.actorId),exact=advance(actor,45);
  compareRetained(r.projection,exact.state,0);dispatched++;
 }
 assert.equal(dispatched,count);assert.equal(calendar.size,0);
 console.log('HYBRID_COMPACT_INTERVAL '+JSON.stringify({npcs:100,eligible:count,quarterHourBaseline:count*3,
  actualFrontierDispatches:dispatched,retainedFields:'needs, place, activity, money, payroll carry',scope:'isolated 45-minute sleep intervals; not integrated city speedup'}));
});
