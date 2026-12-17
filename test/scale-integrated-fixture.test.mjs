import test from 'node:test';
import assert from 'node:assert/strict';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {validateMinuteGame,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {plannedScaleWeek} from '../web/domain/scale-district-plan.mjs';
import {planWalking,nodePosition} from '../web/domain/walking.mjs';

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
