import test from 'node:test';
import assert from 'node:assert/strict';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {validateMinuteGame,loadMinuteGame,createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {plannedScaleWeek} from '../web/domain/scale-district-plan.mjs';
import {planWalking,nodePosition,quotePhysicalTravel} from '../web/domain/walking.mjs';
import {automaticTravelLeg} from '../web/domain/transport-policy.mjs';

test('expanded fixtures use canonical actors, finite sites and stable legacy identities',()=>{
 const baseline=benchmarkWorld({npcs:100,studentJobs:true,social:true});
 for(const npcs of [250,500,1000]){
  const world=benchmarkWorld({npcs,studentJobs:true,social:true});
  const ids=activePopulationIds(world.population);
  assert.equal(ids.length,npcs);
  assert.equal(new Set(ids).size,npcs);
  assert(validateMinuteGame(world));
  assert.deepEqual(loadMinuteGame(JSON.stringify(world)),world);
  for(const id of activePopulationIds(baseline.population))
   assert.deepEqual(npcActor(world,id),npcActor(baseline,id));
  for(const id of ids.slice(100)){
   const n=npcIdentity(id),a=npcActor(world,id);
   assert.deepEqual(a.week,plannedScaleWeek(n));
   const route=planWalking(nodePosition(a.place),a.workplace);
   assert(route.duration>0&&route.meters===route.duration*80);
  }
 }
});
test('250 real NPC advance atomically and initialize the indexed hybrid registry',()=>{
 const world=benchmarkWorld({npcs:250,studentJobs:true,social:true});
 const result=benchmarkAdvance(world,15);
 assert.equal(Object.keys(result.npcReports).length,250);
 const lab=createHybridTransitionLab({learningMode:'reduced',deferQuietSleep:true,reuseDetailedDrafts:true});
 lab.enableIndexedSocial(world);
 assert.equal(lab.size,250);
 const out=lab.advanceIndexedSocial(15);
 assert.equal(out.metrics.residentCount,250);
 assert.equal(Object.keys(out.reports).length,250);
 for(const id of activePopulationIds(world.population))assert.equal(lab.readActor(id).timeline.minute,15);
});

const own='scale-v1-s01-park',other='scale-v1-s02-park',inactive='scale-v1-s04-park';
function blocked(actor,destination){
 const before=structuredClone(actor);
 const r=executeMinuteCommand(actor,{type:'activity.start',id:'travel',destination});
 assert.equal(r.ok,false);assert.equal(r.code,'SCALE_SITE_FORBIDDEN');
 assert.deepEqual(r.state,before);assert.deepEqual(actor,before);
}
test('legacy saves cannot visit experimental geometry through commands or route quotations',()=>{
 const legacy=createMinuteGame({walking:true});
 blocked(legacy,own);
 assert.throws(()=>quotePhysicalTravel(legacy,own),{code:'SCALE_SITE_FORBIDDEN'});
 assert.throws(()=>automaticTravelLeg(legacy,own),{code:'SCALE_SITE_FORBIDDEN'});
 assert.throws(()=>createMinuteGame({place:own,walking:true}),{code:'SCALE_SITE_FORBIDDEN'});
 blocked(createMinuteGame(),own);
 const world=benchmarkWorld({npcs:100,studentJobs:true,social:true});
 blocked(world,own);
});
test('expanded NPC access is derived from canonical home, not globally enabled destinations',()=>{
 const world=benchmarkWorld({npcs:250,studentJobs:true,social:true});
 blocked(world,own);blocked(world,inactive);
 blocked(npcActor(world,'m'),own);
 const id=activePopulationIds(world.population)[100],actor=npcActor(world,id);
 assert.equal(npcIdentity(id).socialPlace,own);
 const started=executeMinuteCommand(actor,{type:'activity.start',id:'travel',destination:own});
 assert.ok(started.ok,started.code);assert.equal(started.state.timeline.activity.destination,own);
 blocked(actor,other);blocked(actor,inactive);
 assert.throws(()=>quotePhysicalTravel(actor,inactive),{code:'SCALE_SITE_FORBIDDEN'});
});
test('load rejects foreign locations, mid-edge positions and even valid routes to disabled sectors',()=>{
 const original=createMinuteGame({walking:true});
 const moved=structuredClone(original);moved.place=own;moved.mobility.position=nodePosition(own);
 assert.throws(()=>loadMinuteGame(JSON.stringify(moved)),{code:'SCALE_SITE_FORBIDDEN'});
 const route=planWalking(nodePosition('home'),own);
 const foreignEdge=route.segments.at(-1).edge;
 const stranded=structuredClone(original);stranded.place=null;stranded.mobility.position={edge:foreignEdge,offset:80};
 assert.throws(()=>loadMinuteGame(JSON.stringify(stranded)),{code:'SCALE_SITE_FORBIDDEN'});
 const started=executeMinuteCommand(original,{type:'activity.start',id:'travel',destination:'work'});
 assert.ok(started.ok,started.code);
 const forged=structuredClone(started.state);
 Object.assign(forged.timeline.activity,{destination:own,route,end:route.duration});
 assert.throws(()=>loadMinuteGame(JSON.stringify(forged)),{code:'SCALE_SITE_FORBIDDEN'});
 const world=benchmarkWorld({npcs:250,studentJobs:true,social:true});
 const id=activePopulationIds(world.population)[100],record=world.population.actors[id];
 record.place=inactive;record.mobility.position=nodePosition(inactive);
 assert.throws(()=>loadMinuteGame(JSON.stringify(world)),{code:'SCALE_SITE_FORBIDDEN'});
});
