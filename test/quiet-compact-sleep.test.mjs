import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand,minuteActivities} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor,replaceNpcActor} from '../web/application/minute-population.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
import {skillKeys} from '../web/domain/learning.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {compareIndexedSocial,verifyIndexedSocialReplay} from '../scripts/compare-indexed-social.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const createLab=(world,deferQuietSleep)=>{const lab=createHybridTransitionLab({learningMode:'reduced',deferQuietSleep});lab.enableIndexedSocial(world);return lab;};
const plan=(minute,ids,detailed=[])=>({minute,lod0:['p'],lod1:ids.filter(id=>detailed.includes(id)),
 lod2:[],lod3:ids.filter(id=>!detailed.includes(id)),lod4:[]});
const common=({skills,memory,...rest})=>rest;
function equalActors(a,b){
 assert.deepEqual(common(a),common(b));
 for(const k of skillKeys){
  assert(Math.abs(a.skills[k]-b.skills[k])<1e-8);
  assert(Math.abs(a.memory[k]-b.memory[k])<1e-8);
 }
}
function compare(a,b,x,y,ids){
 for(const k of ['reports','started','completed','promotions','socialMetrics'])assert.deepEqual(x[k],y[k]);
 assert.deepEqual(a.socialView(),b.socialView());
 for(const id of ids)equalActors(a.readActor(id),b.readActor(id));
}
function setSleeping(world,id,duration){
 const a=npcActor(world,id);
 const sleep=run(a,{type:'activity.start',id:'sleep',duration}).state;
 world.population=replaceNpcActor(world.population,id,sleep);
}
test('quiet compact sleepers retain old anchors across interior observations and materialize before pin or promotion',()=>{
 const world=benchmarkWorld({npcs:10,social:true}),ids=activePopulationIds(world.population);
 const eager=createLab(world,false),lazy=createLab(world,true);
 for(const lab of [eager,lazy])lab.applyDetailPlan(plan(0,ids,['m','f']));
 let out;
 for(const t of [15,30]){
  const ordinary=eager.advanceIndexedSocial(t);out=lazy.advanceIndexedSocial(t);compare(eager,lazy,ordinary,out,ids);
 }
 assert(out.metrics.quietSleep.deferredSlices>0);
 const representation=lazy.inspectRepresentations(),sleeping=representation.residents.find(e=>e.sleepLease);
 assert(sleeping);assert(sleeping.record.minute<30);assert.equal(sleeping.sleepLease.minute,30);
 const id=sleeping.id,before=lazy.inspectRepresentations();
 assert.equal(lazy.readActor(id).timeline.minute,30);assert.equal(lazy.view(id).record.minute,30);
 assert.equal(lazy.spatialActor(id).timeline.minute,30);assert.deepEqual(lazy.inspectRepresentations(),before);
 equalActors(eager.pin(id),lazy.pin(id));assert.equal(lazy.view(id).lod,1);
 assert.throws(()=>lazy.demote(id),/HYBRID_DEMOTION_BLOCKED/);
 for(const lab of [eager,lazy]){lab.unpin(id);lab.demote(id);}
 for(const t of [45,60,75])compare(eager,lazy,eager.advanceIndexedSocial(t),lazy.advanceIndexedSocial(t),ids);
 assert.equal(lazy.socialView().minute,75);assert.equal(lazy.size,ids.length);
});
test('quiet sleep reconciles before midnight housing and the wake frontier without losing or duplicating a charge',()=>{
 let world=createMinuteGame({profile:'learning',walking:true,population:true,minute:1395});
 const ids=activePopulationIds(world.population);
 for(const id of ids)setSleeping(world,id,90);
 world=run(world,{type:'npcSocial.configure',enabled:true}).state;
 const eager=createLab(world,false),lazy=createLab(world,true);
 for(const lab of [eager,lazy])lab.applyDetailPlan(plan(1395,ids));
 for(const t of [1410,1425]){
  const x=eager.advanceIndexedSocial(t),y=lazy.advanceIndexedSocial(t);compare(eager,lazy,x,y,ids);
  assert.equal(y.metrics.quietSleep.deferredSlices,ids.length);
 }
 const x=eager.advanceIndexedSocial(1440),y=lazy.advanceIndexedSocial(1440);compare(eager,lazy,x,y,ids);
 assert.equal(y.metrics.quietSleep.settlements,ids.length);
 for(const id of ids)assert.equal(y.reports[id].ledger['daily.housing'],'-1200');
 for(const t of [1455,1470,1485,1500]){
  const a=eager.advanceIndexedSocial(t),b=lazy.advanceIndexedSocial(t);compare(eager,lazy,a,b,ids);
  for(const id of ids)assert.equal(b.reports[id].ledger['daily.housing'],undefined);
 }
});
test('a late detailed failure rolls back deferred anchors, reports and the spatial clock',()=>{
 let world=createMinuteGame({profile:'learning',walking:true,population:true,minute:0});
 setSleeping(world,'m',120);
 let rich=npcActor(world,'f');rich.place='work';rich.mobility.position={node:'work'};
 rich=run(rich,{type:'activity.start',id:'work',duration:60}).state;
 rich.moneyCents=(BigInt(maxMoneyCents)-225n).toString();world.population=replaceNpcActor(world.population,'f',rich);
 world=run(world,{type:'npcSocial.configure',enabled:true}).state;
 const lab=createLab(world,true);lab.applyDetailPlan(plan(0,activePopulationIds(world.population),['f']));
 const first=lab.advanceIndexedSocial(15);assert.equal(first.metrics.quietSleep.deferredSlices,1);
 const before=lab.inspectRepresentations(),social=lab.socialView();
 assert.throws(()=>lab.advanceIndexedSocial(30),/HYBRID_DETAIL_ADVANCE_FAILED:f:MONEY_OVERFLOW/);
 assert.deepEqual(lab.inspectRepresentations(),before);assert.deepEqual(lab.socialView(),social);
 assert.equal(lab.readActor('m').timeline.minute,15);
});
test('descriptor replacement reconciles old sleep effects before applying new effects, without exposing stale needs',()=>{
 let world=createMinuteGame({profile:'learning',walking:true,population:true,minute:0});
 const ids=activePopulationIds(world.population);
 for(const id of ids)setSleeping(world,id,120);
 world=run(world,{type:'npcSocial.configure',enabled:true}).state;
 const eager=createLab(world,false),lazy=createLab(world,true);
 for(const lab of [eager,lazy])lab.applyDetailPlan(plan(0,ids));
 compare(eager,lazy,eager.advanceIndexedSocial(15),lazy.advanceIndexedSocial(15),ids);
 const descriptor=minuteActivities.sleep,original=descriptor.energy;
 try{
  descriptor.energy=original+1;
  const x=eager.advanceIndexedSocial(30),y=lazy.advanceIndexedSocial(30);
  compare(eager,lazy,x,y,ids);assert.equal(y.metrics.quietSleep.settlements,ids.length);
  assert.equal(y.metrics.quietSleep.deferredSlices,0);
 }finally{descriptor.energy=original;}
});
test('paired quiet-sleep audit compares identical mixed workload and verifies canonical replay at every boundary',()=>{
 const r=compareIndexedSocial({npcs:10,pairs:1,repeats:1,deferQuietSleep:true});
 assert.equal(r.baseMode,'mixed');assert.equal(r.headMode,'deferred');
 assert(r.mixedMetrics.quietSleep.deferredSlices>0&&r.mixedMetrics.quietSleep.settlements>0);
 assert(r.mixedMetrics.frontierDispatches<r.detailedMetrics.frontierDispatches);
 assert(r.learningErrors.maxSkillError<1e-8);assert.match(r.fingerprint,/^[a-f0-9]{64}$/);
 const replay=verifyIndexedSocialReplay({npcs:10,days:2,deferQuietSleep:true});
 assert.equal(replay.boundaries,192);assert(replay.quietSleep.deferredSlices>0);
 assert.equal(replay.actorMinutes,28800);assert(replay.maxSkillError<=.5);
});
