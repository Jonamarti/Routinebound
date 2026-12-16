import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createNpcDraftScope} from '../web/application/npc-draft-scope.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {activePopulationIds,npcActor,replaceNpcActor} from '../web/application/minute-population.mjs';
import {createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';

const plan=(minute,ids,detailed)=>({minute,lod0:['p'],lod1:ids.filter(id=>detailed.includes(id)),
 lod2:[],lod3:ids.filter(id=>!detailed.includes(id)),lod4:[]});
const lab=(world,enabled)=>{
 const l=createHybridTransitionLab({learningMode:'reduced',deferQuietSleep:true,reuseDetailedDrafts:enabled});
 l.enableIndexedSocial(world);return l;
};
const counters=()=>({npcFullDraftClones:0,npcDetachedWeekDraftClones:0,npcGuardedDraftClones:0,
 npcGuardedDraftFallbacks:0,npcDenseWeekChecks:0,npcDenseWeekCacheHits:0});
function compareDay(mode){
 const world=benchmarkWorld({npcs:4,social:true}),ids=activePopulationIds(world.population);
 const base=lab(world,false),fast=lab(world,true),original=structuredClone(world),stats=counters();
 for(let t=0;t<=1440;t+=15){
  if(t){
   const b=base.advanceIndexedSocial(t),a=fast.advanceIndexedSocial(t);
   const {detailedDrafts,...metrics}=a.metrics;
   for(const k of Object.keys(stats))stats[k]+=detailedDrafts[k];
   assert.deepEqual({...a,metrics},b,'report mismatch at '+t);
   assert.deepEqual(fast.socialView(),base.socialView());
   for(const id of ids)assert.deepEqual(fast.readActor(id),base.readActor(id),'actor mismatch '+id+' at '+t);
  }
  const detailed=mode==='detailed'?ids:ids.slice(0,t%120<60?2:1);
  assert.deepEqual(fast.applyDetailPlan(plan(t,ids,detailed)),base.applyDetailPlan(plan(t,ids,detailed)));
  // Public lab projections must never expose the private frozen week.
  const snapshot=fast.readActor(ids[0]);snapshot.week[0][0]='corrupted external copy';
  assert.deepEqual(fast.readActor(ids[0]),base.readActor(ids[0]));
  const view=fast.view(ids[0]);
  if(view.actor){view.actor.week[0][0]='corrupted view';assert.deepEqual(fast.readActor(ids[0]),base.readActor(ids[0]));}
 }
 assert.deepEqual(fast.inspectRepresentations(),base.inspectRepresentations());
 assert.deepEqual(world,original);
 assert(stats.npcFullDraftClones>0&&stats.npcGuardedDraftClones>0&&stats.npcDenseWeekCacheHits>0);
 return stats;
}
test('owned indexed detailed drafts preserve every daily report, actor, and social boundary',()=>{
 const stats=compareDay('detailed');console.log('HYBRID_OWNED_DRAFT_SMOKE '+JSON.stringify(stats));
});
test('owned indexed drafts remain exact across compact transitions, reservations and detached views',()=>{
 compareDay('mixed');
});
test('frozen private week is detached, and aliases force whole native fallback',()=>{
 const actor=createMinuteGame({profile:'learning',walking:true}),stats=counters();
 const scoped=createNpcDraftScope({freezeOwnedWeeks:true}),cmd={type:'routine.advance',minutes:15};
 const a=scoped(actor,cmd,stats);
 assert(Object.isFrozen(a.week)&&a.week.every(Object.isFrozen));
 assert(!Object.isFrozen(actor.week));assert.notEqual(a.week,actor.week);
 const b=scoped(a,cmd,stats);
 assert.equal(b.week,a.week);assert.equal(stats.npcGuardedDraftClones,1);
 a.alias=a.week[0];
 const fallback=scoped(a,cmd,stats);
 assert.equal(stats.npcGuardedDraftFallbacks,1);
 assert.equal(fallback.alias,fallback.week[0]);assert.notEqual(fallback.week,a.week);
});
test('owned detailed registry rolls back whole boundary on late wage overflow',()=>{
 let world=createMinuteGame({profile:'learning',walking:true,population:true,minute:540});
 let rich=structuredClone(npcActor(world,'m'));rich.place='work';rich.mobility.position={node:'work'};
 const start=executeMinuteCommand(rich,{type:'activity.start',id:'work',duration:60});
 assert(start.ok,start.code+': '+start.error);rich=start.state;rich.moneyCents=maxMoneyCents;
 world.population=replaceNpcActor(world.population,'m',rich);
 const enabled=executeMinuteCommand(world,{type:'npcSocial.configure',enabled:true});
 assert(enabled.ok,enabled.code+': '+enabled.error);
 const l=lab(enabled.state,true);
 l.applyDetailPlan(plan(540,activePopulationIds(enabled.state.population),['m']));
 const before=l.inspectRepresentations(),social=l.socialView();
 assert.throws(()=>l.advanceIndexedSocial(555),/HYBRID_DETAIL_ADVANCE_FAILED:m:MONEY_OVERFLOW/);
 assert.deepEqual(l.inspectRepresentations(),before);assert.deepEqual(l.socialView(),social);
});
